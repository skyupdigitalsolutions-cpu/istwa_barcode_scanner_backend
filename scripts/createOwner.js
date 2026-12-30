import { createInterface } from 'node:readline/promises';
import argon2 from 'argon2';
import { createUserSchema, OWNER } from '#shared';
import { connectDatabase, prepareDatabase } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { userRepository } from '../src/repositories/user.repository.js';

async function ask() {
  const { OWNER_NAME: name, OWNER_LOGIN: login, OWNER_PASSWORD: password } = process.env;
  if (name && login && password) return { name, login, password };
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answers = {
    name: await prompt.question('Your name: '),
    login: await prompt.question('Email or mobile number to log in with: '),
    password: await prompt.question('Choose a password (at least 10 characters): '),
  };
  prompt.close();
  return answers;
}

async function run() {
  const config = readConfig();
  const result = createUserSchema.safeParse({ ...(await ask()), role: OWNER });
  if (!result.success) throw new Error(result.error.issues.map((i) => i.message).join('\n'));

  const { client, db } = await connectDatabase(config);
  try {
    await prepareDatabase(db);
    const { password, ...user } = result.data;
    const now = new Date();
    await userRepository(db).insert({ ...user, password_hash: await argon2.hash(password),
      active: true, token_version: 1, created_at: now, updated_at: now });
    console.log(`Owner login created: ${user.login}`);
  } catch (error) {
    if (error.code === 11000) throw new Error('This login already exists.', { cause: error });
    throw error;
  } finally {
    await client.close();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
