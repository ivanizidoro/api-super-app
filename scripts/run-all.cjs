const { spawn } = require('node:child_process');

const root = process.cwd();
const mode = process.argv[2] === 'start' ? 'start' : 'dev';
const scripts = [mode, `${mode}:v1`];
const children = [];
let stopping = false;

function stopAll(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
    try {
      if (process.platform === 'win32') child.kill('SIGTERM');
      else process.kill(-child.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

for (const script of scripts) {
  const child = spawn('npm', ['run', script], {
    cwd: root,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    shell: process.platform === 'win32'
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`Não foi possível iniciar "npm run ${script}".`, error);
    stopAll(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`"npm run ${script}" encerrou${signal ? ` com ${signal}` : ` (código ${code})`}. Finalizando os demais serviços.`);
      stopAll(code || 1);
    }
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

console.log(`Iniciando API principal (3000) e API V1 (3001) em modo ${mode}. Pressione Ctrl+C para encerrar as duas.`);
