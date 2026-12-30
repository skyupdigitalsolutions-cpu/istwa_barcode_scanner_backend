import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const inProject = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const envFile = inProject('.env');

const LOCAL_ADDRESS = 'mongodb://localhost:27017/';
const QUESTION = `MongoDB address (press Enter for ${LOCAL_ADDRESS}): `;
const isUnfinished = (text) => !/^MONGODB_URI=\S/m.test(text) || /^JWT_SECRET=\s*(replace-|$)/m.test(text);

async function askAddress() {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const address = (await prompt.question(QUESTION)).trim();
      if (!address) return LOCAL_ADDRESS;
      if (!/^mongodb(\+srv)?:\/\/\S+$/.test(address)) console.log('It must start with mongodb:// or mongodb+srv://');
      else if (/[<>]/.test(address)) console.log('Replace <db_password> with your real database password, without < and >.');
      else return address;
    }
  } finally {
    prompt.close();
  }
}

async function run() {
  if (existsSync(envFile) && !isUnfinished(readFileSync(envFile, 'utf8'))) {
    console.log('The .env file is already complete, so its settings are kept.');
  } else {
    const values = { MONGODB_URI: await askAddress(), JWT_SECRET: randomBytes(48).toString('hex') };
    const text = readFileSync(inProject('.env.example'), 'utf8')
      .replace(/^(MONGODB_URI|JWT_SECRET)=.*$/gm, (line, name) => `${name}='${values[name]}'`);
    writeFileSync(envFile, text, { mode: 0o600 });
    console.log('Settings saved in the .env file.');
  }

  console.log('\nNow create your login for the ISTWA software. This is not your MongoDB login.');
  const { status } = spawnSync(process.execPath, [inProject('scripts/createOwner.js')], { stdio: 'inherit' });
  if (status !== 0) throw new Error('\nThe login was not created. Run again: npm run setup\nTo change the MongoDB address, edit the .env file.');
  console.log('\nReady. Start the server with: npm run dev');
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
