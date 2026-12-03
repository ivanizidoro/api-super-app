import type { ApiDatabase, PushDeliveryCandidate } from './database.js';
import {
  decryptCredentials,
  decryptSgpCentralCredentials,
  type SgpCentralCredentials
} from './erp/credentialEncryption.js';
import { getErpAdapter } from './erp/gateway.js';
import type { SgpCredentials } from './erp/types.js';

const SAO_PAULO_TIME_ZONE = 'America/Sao_Paulo';
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const PAGE_SIZE = 100;
const DELIVERY_BATCH_SIZE = 25;

type WorkerLogger = {
  info: (message: string, context?: Record<string, unknown>) => void;
  warn: (message: string, context?: Record<string, unknown>) => void;
  error: (message: string, context?: Record<string, unknown>) => void;
};

function getLocalDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SAO_PAULO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day)
  };
}

function getLocalDateKey(date: Date): string {
  const { year, month, day } = getLocalDateParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getPaymentReminderDate(now: Date): string {
  const { year, month, day } = getLocalDateParts(now);
  return new Date(Date.UTC(year, month - 1, day + 3)).toISOString().slice(0, 10);
}

function makeDateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function expoAccessHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
  if (process.env.EXPO_ACCESS_TOKEN) {
    headers.Authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
  }
  return headers;
}

async function sendExpoPushDelivery(
  database: ApiDatabase,
  delivery: PushDeliveryCandidate,
  now: Date
): Promise<{ result: 'sent' | 'retry' | 'skipped'; error?: string }> {
  let accepted = false;
  let onlyInvalidTokens = true;
  const errors: string[] = [];

  for (let offset = 0; offset < delivery.tokens.length; offset += 100) {
    const tokens = delivery.tokens.slice(offset, offset + 100);
    const messages = tokens.map((to) => ({
      to,
      sound: 'default',
      title: delivery.title,
      body: delivery.message,
      data: { destination: delivery.destination },
      channelId: 'default'
    }));
    const response = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: expoAccessHeaders(),
      body: JSON.stringify(messages),
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) {
      onlyInvalidTokens = false;
      errors.push(`Expo Push Service returned HTTP ${response.status}.`);
      continue;
    }

    const body: unknown = await response.json();
    const tickets = body && typeof body === 'object' && 'data' in body
      ? (body as { data?: unknown }).data
      : undefined;
    if (!Array.isArray(tickets) || tickets.length !== tokens.length) {
      onlyInvalidTokens = false;
      errors.push('Expo Push Service returned an invalid ticket response.');
      continue;
    }

    for (const [index, ticket] of tickets.entries()) {
      if (ticket && typeof ticket === 'object' && 'status' in ticket && ticket.status === 'ok') {
        accepted = true;
        onlyInvalidTokens = false;
        continue;
      }
      const ticketError = ticket && typeof ticket === 'object'
        && 'details' in ticket
        && ticket.details && typeof ticket.details === 'object'
        && 'error' in ticket.details
        ? String(ticket.details.error)
        : 'Push delivery was rejected.';
      if (ticketError === 'DeviceNotRegistered') {
        await database.deleteClientPushToken({
          tenantId: delivery.tenantId,
          clientId: delivery.userId,
          token: tokens[index]!
        });
      } else {
        onlyInvalidTokens = false;
        errors.push(ticketError);
      }
    }
  }

  if (accepted) return { result: 'sent' };
  if (onlyInvalidTokens) return { result: 'skipped' };
  return { result: 'retry', error: errors.join('; ').slice(0, 500) };
}

async function processPendingDeliveries(database: ApiDatabase, logger: WorkerLogger) {
  const now = new Date();
  const deliveries = await database.claimPendingPushDeliveries({
    now,
    leaseUntil: new Date(now.getTime() + 5 * 60 * 1000),
    limit: DELIVERY_BATCH_SIZE
  });
  for (const delivery of deliveries) {
    try {
      const result = await sendExpoPushDelivery(database, delivery, now);
      await database.finishPushDelivery({ deliveryId: delivery.id, ...result, now: new Date() });
    } catch (error) {
      logger.warn('Push delivery failed and will be retried.', {
        deliveryId: delivery.id,
        errorName: error instanceof Error ? error.name : 'UnknownError'
      });
      await database.finishPushDelivery({
        deliveryId: delivery.id,
        result: 'retry',
        error: 'The push provider could not be reached.',
        now: new Date()
      });
    }
  }
}

async function scanPaymentReminders(database: ApiDatabase, logger: WorkerLogger, now: Date): Promise<boolean> {
  const reminderDate = getPaymentReminderDate(now);
  const dueDate = makeDateOnly(reminderDate);
  if (!dueDate) throw new Error('The payment reminder date could not be calculated.');
  let scanIncomplete = false;

  for (let tenantOffset = 0; ; tenantOffset += PAGE_SIZE) {
    const tenants = await database.listTenants({ limit: PAGE_SIZE, offset: tenantOffset });
    for (const tenant of tenants.items) {
      if (tenant.status !== 'ACTIVE') continue;
      const configuration = await database.getTenantAppConfiguration(tenant.id);
      if (!configuration?.features.billing || !configuration.features.notifications) continue;
      const integration = await database.getTenantErpIntegration(tenant.id, 'sgp');
      if (integration?.status !== 'connected' || !integration.credentialsEncrypted) continue;

      let credentials: SgpCredentials;
      try {
        credentials = decryptCredentials(integration.credentialsEncrypted);
      } catch (error) {
        logger.warn('Payment reminder scan skipped a tenant with unavailable SGP credentials.', {
          tenantId: tenant.id,
          errorName: error instanceof Error ? error.name : 'UnknownError'
        });
        continue;
      }

      for (let clientOffset = 0; ; clientOffset += PAGE_SIZE) {
        const clients = await database.listTenantClients(tenant.id, { limit: PAGE_SIZE, offset: clientOffset });
        for (const client of clients.items) {
          if (!client.active || !client.erpCustomerId) continue;
          const encryptedCentralCredentials = await database.getClientSgpCentralCredentials(tenant.id, client.id);
          if (!encryptedCentralCredentials) continue;

          let centralCredentials: SgpCentralCredentials;
          try {
            centralCredentials = decryptSgpCentralCredentials(encryptedCentralCredentials);
          } catch (error) {
            logger.warn('Payment reminder scan skipped a client with unavailable SGP Central credentials.', {
              tenantId: tenant.id,
              clientId: client.id,
              errorName: error instanceof Error ? error.name : 'UnknownError'
            });
            continue;
          }

          const clientService = getErpAdapter('sgp').createCustomerService(
            credentials,
            centralCredentials
          );
          const contracts = await database.listTenantClientContracts(tenant.id, client.id);
          for (const contract of contracts ?? []) {
            try {
              const billing = await clientService.getSgpBilling(
                { id: tenant.id },
                { sgpCustomerId: client.erpCustomerId, sgpContractId: contract.contractId }
              );
              for (const invoice of billing.invoices) {
                if (invoice.status !== 'pending' || invoice.dueDate !== reminderDate) continue;
                await database.createPaymentReminderNotification({
                  tenantId: tenant.id,
                  clientId: client.id,
                  contractId: contract.contractId,
                  invoiceId: invoice.id,
                  dueDate,
                  title: 'Lembrete de pagamento',
                  message: 'Você tem uma fatura vencendo em três dias. Acesse o aplicativo para consultar os detalhes.',
                  expiresAt: new Date(dueDate.getTime() + 24 * 60 * 60 * 1000)
                });
              }
            } catch (error) {
              scanIncomplete = true;
              logger.warn('Could not scan a client contract for payment reminders.', {
                tenantId: tenant.id,
                clientId: client.id,
                errorName: error instanceof Error ? error.name : 'UnknownError'
              });
            }
          }
        }
        if (clientOffset + clients.items.length >= clients.total || !clients.items.length) break;
      }
    }
    if (tenantOffset + tenants.items.length >= tenants.total || !tenants.items.length) break;
  }
  if (scanIncomplete) {
    logger.warn('Daily payment reminder scan completed with errors.', { dueDate: reminderDate });
  } else {
    logger.info('Daily payment reminder scan completed.', { dueDate: reminderDate });
  }
  return !scanIncomplete;
}

export function startPushNotificationWorker(
  database: ApiDatabase,
  logger: WorkerLogger = console,
  deliveryIntervalMs = 10_000,
  reminderIntervalMs = 30 * 60 * 1000
) {
  let deliveryTask: Promise<void> | null = null;
  let reminderTask: Promise<void> | null = null;
  let lastSuccessfulReminderDate = '';
  let stopped = false;

  const runDeliveries = () => {
    if (deliveryTask || stopped) return;
    deliveryTask = processPendingDeliveries(database, logger)
      .catch((error: unknown) => {
        logger.error('Push delivery queue polling failed.', {
          errorName: error instanceof Error ? error.name : 'UnknownError'
        });
      })
      .finally(() => { deliveryTask = null; });
  };
  const runReminders = () => {
    const today = getLocalDateKey(new Date());
    if (reminderTask || stopped || lastSuccessfulReminderDate === today) return;
    reminderTask = scanPaymentReminders(database, logger, new Date())
      .then((complete) => {
        if (complete) lastSuccessfulReminderDate = today;
      })
      .catch((error: unknown) => {
        logger.error('Payment reminder scan failed.', {
          errorName: error instanceof Error ? error.name : 'UnknownError'
        });
      })
      .finally(() => { reminderTask = null; });
  };

  runDeliveries();
  runReminders();
  const deliveryTimer = setInterval(runDeliveries, deliveryIntervalMs);
  const reminderTimer = setInterval(runReminders, reminderIntervalMs);
  deliveryTimer.unref();
  reminderTimer.unref();

  return async () => {
    stopped = true;
    clearInterval(deliveryTimer);
    clearInterval(reminderTimer);
    await Promise.all([deliveryTask, reminderTask]);
  };
}
