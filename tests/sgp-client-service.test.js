const assert = require('node:assert/strict');
const test = require('node:test');
const { createSgpClientService } = require('../src/sgpClientService.cjs');

test('billing uses the authenticated Central credentials and normalizes payment details', async () => {
  let centralRequest;
  const service = createSgpClientService(
    async () => {
      throw new Error('The provider-token API should not be used for Central billing.');
    },
    async (_tenant, path, fields, credentials) => {
      centralRequest = { path, fields, credentials };
      return {
        faturas: [{
          id: 61749,
          numero_documento: 61604,
          vencimento: '2030-07-10',
          vencimento_atualizado: '2030-07-10',
          status: 'Gerado',
          statusid: 1,
          valorcorrigido: 104.13,
          link: '/cliente/boleto/61749/',
          linhadigitavel: '00491.23409',
          codigopix: 'pix-payload'
        }]
      };
    },
    'https://api.sgp.net.br',
    { cpfcnpj: '12345678901', password: 'central-password' }
  );

  const billing = await service.getSgpBilling({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(centralRequest.path, '/api/central/titulos/');
  assert.deepEqual(centralRequest.fields, { contrato: '306', offset: '0', limit: '250' });
  assert.deepEqual(centralRequest.credentials, { cpfcnpj: '12345678901', password: 'central-password' });
  assert.equal(billing.invoices[0].link, 'https://api.sgp.net.br/cliente/boleto/61749/');
  assert.equal(billing.invoices[0].linhaDigitavel, '00491.23409');
  assert.equal(billing.invoices[0].pixCode, 'pix-payload');
});

test('billing rejects boleto links outside the SGP domain', async () => {
  const service = createSgpClientService(
    async () => null,
    async () => ({
      faturas: [{
        id: 61749,
        vencimento: '2030-07-10',
        statusid: 1,
        valor: 10,
        link: 'https://example.com/fake-boleto'
      }]
    }),
    'https://api.sgp.net.br',
    { cpfcnpj: '12345678901', password: 'central-password' }
  );

  const billing = await service.getSgpBilling({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(billing.invoices[0].link, null);
});

test('contract details include the registered plan and RADIUS status resolves online sessions', async () => {
  const requests = [];
  const service = createSgpClientService(
    async (_tenant, path, fields) => {
      requests.push({ path, fields });
      if (path === '/api/ura/consultacliente/') {
        return {
          contratos: [{
            contratoId: 306,
            contratoStatusDisplay: 'Ativo',
            planointernet: 'Fibra 600 Mega',
            planointernet_valor: '119,90',
            servico_tipo_conexao: 'PPPoE',
            servico_login: 'cliente-306',
            servico_endereco: 'Rua das Flores',
            servico_numero: '123',
            servico_bairro: 'Centro',
            servico_cidade: 'Campinas'
          }]
        };
      }
      return {
        result: [{ pppoe_login: 'cliente-306', online: true, ip: '192.0.2.10' }]
      };
    },
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });
  const status = await service.getSgpPppoeStatus({ id: 'tenant-a' }, contract.pppoeLogin);

  assert.equal(contract.contractStatus, 'Ativo');
  assert.equal(contract.plan, 'Fibra 600 Mega');
  assert.equal(contract.planPrice, 119.9);
  assert.equal(contract.installationAddress, 'Rua das Flores, 123 · Centro · Campinas');
  assert.equal(contract.connectionType, 'PPPoE');
  assert.equal(status.status, 'online');
  assert.equal(status.ip, '192.0.2.10');
  assert.deepEqual(requests[1], {
    path: '/ws/radius/radacct/list/all/',
    fields: { username: 'cliente-306', offset: '0', limit: '10' }
  });
});

test('contract plan falls back to the generic service plan when internet plan is blank', async () => {
  const service = createSgpClientService(
    async () => ({
      contratos: [{
        contratoId: '306',
        planointernet: ' ',
        servico_plano: 'Telefonia IP'
      }]
    }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(contract.plan, 'Telefonia IP');
  assert.equal(contract.installationAddress, null);
});

test('contract installation address reads nested SGP address fields', async () => {
  const service = createSgpClientService(
    async () => ({
      contratos: [{
        contratoId: '306',
        numero: '123',
        endereco: {
          logradouro: 'Rua das Flores',
          bairro: 'Centro',
          cidade: { nome: 'Campinas' }
        }
      }]
    }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(contract.installationAddress, 'Rua das Flores, 123 · Centro · Campinas');
});

test('contract installation address reads flattened fields from the SGP contract consultation', async () => {
  const service = createSgpClientService(
    async () => ({
      msg: 'OK',
      contratos: [{
        contratoId: 306,
        endereco_logradouro: 'Rua das Flores',
        endereco_numero: 126,
        endereco_bairro: 'Centro',
        endereco_cidade: 'Campinas'
      }]
    }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(contract.installationAddress, 'Rua das Flores, 126 · Centro · Campinas');
});

test('contract installation address uses the service address from the SGP client response', async () => {
  const service = createSgpClientService(
    async () => ({
      clientes: [{
        endereco: {
          logradouro: 'Rua de cobranca',
          numero: 10,
          bairro: 'Centro',
          cidade: 'Campinas'
        },
        contratos: [{
          contrato: 306,
          status: 'Ativo',
          servicos: [{
            id: 501,
            tipo: 'Internet',
            plano: { descricao: 'Fibra 600 Mega' },
            login: 'cliente-306',
            endereco: {
              logradouro: 'Avenida de instalacao',
              numero: 126,
              bairro: 'Jardim',
              cidade: 'Sumare'
            }
          }]
        }]
      }]
    }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(contract.contractStatus, 'Ativo');
  assert.equal(contract.plan, 'Fibra 600 Mega');
  assert.equal(contract.installationAddress, 'Avenida de instalacao, 126 · Jardim · Sumare');
  assert.equal(contract.connectionType, 'Internet');
  assert.equal(contract.pppoeLogin, 'cliente-306');
});

test('contract installation address is hidden when SGP returns only a number', async () => {
  const service = createSgpClientService(
    async () => ({
      contratos: [{ contratoId: '306', numero: '126' }]
    }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const contract = await service.getSgpContract({ id: 'tenant-a' }, { sgpContractId: '306' });

  assert.equal(contract.installationAddress, null);
});

test('RADIUS status reports offline only for a matching PPPoE account', async () => {
  const service = createSgpClientService(
    async () => ({ result: [{ pppoe_login: 'cliente-306', online: false }] }),
    async () => null,
    'https://api.sgp.net.br'
  );

  const status = await service.getSgpPppoeStatus({ id: 'tenant-a' }, 'cliente-306');
  assert.equal(status.status, 'offline');
});

test('RADIUS status remains unknown when the contract has no PPPoE login', async () => {
  const service = createSgpClientService(
    async () => {
      throw new Error('No request should be sent without a PPPoE login.');
    },
    async () => null,
    'https://api.sgp.net.br'
  );

  const status = await service.getSgpPppoeStatus({ id: 'tenant-a' }, null);
  assert.equal(status.status, 'unknown');
  assert.match(status.statusMessage, /login PPPoE cadastrado/i);
});
