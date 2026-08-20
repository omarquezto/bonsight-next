/**
 * Alta de usuario desde la terminal.
 *
 *   node lib/sesuveca/db/crear-usuario.mjs "Ana Tocta" ana@sesuveca.com supervisor
 *
 * Resuelve el arranque en frío: sin un supervisor no hay con quién entrar, y
 * sin entrar no se pueden dar de alta usuarios.
 *
 * Es un script de terminal y no un endpoint a propósito. Un endpoint de
 * "crear el primer admin" queda accesible para siempre y es una puerta abierta
 * si alguna vez la tabla queda vacía; para correr esto hay que tener las
 * credenciales de la base.
 *
 * La contraseña se pide por consola con el eco apagado, así no queda en el
 * historial del shell ni en la lista de procesos.
 */

import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { createDirectPool } from './client.js';
import { hashPassword } from '../auth/password.js';

const ROLES = ['supervisor', 'gestion', 'operador'];

function preguntarPassword(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: stdin, output: stdout, terminal: true });
    stdout.write(prompt);

    // readline no trae "modo contraseña": se intercepta la escritura para que
    // los caracteres no se muestren mientras se tipean.
    const escribirOriginal = stdout.write.bind(stdout);
    stdout.write = (chunk, ...args) => {
      if (typeof chunk === 'string' && chunk.trim() && !chunk.includes('\n')) return true;
      return escribirOriginal(chunk, ...args);
    };

    rl.question('', (valor) => {
      stdout.write = escribirOriginal;
      stdout.write('\n');
      rl.close();
      resolve(valor);
    });
  });
}

async function main() {
  const [nombre, email, rol] = process.argv.slice(2);

  if (!nombre || !rol) {
    console.error('Uso: node lib/sesuveca/db/crear-usuario.mjs "<nombre>" <email> <rol>');
    console.error(`Roles: ${ROLES.join(' | ')}  (operador no lleva email ni contraseña)`);
    process.exitCode = 1;
    return;
  }

  if (!ROLES.includes(rol)) {
    console.error(`Rol inválido: ${rol}. Debe ser uno de: ${ROLES.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  const pool = createDirectPool();
  const client = await pool.connect();

  try {
    if (rol === 'operador') {
      const { rows } = await client.query(
        `INSERT INTO sesuveca.usuario (nombre, rol) VALUES ($1, 'operador')
         RETURNING id, nombre, rol`,
        [nombre],
      );
      console.log(`✓ Operador creado: ${rows[0].nombre} (${rows[0].id})`);
      return;
    }

    if (!email) {
      console.error('Supervisor y gestión necesitan email.');
      process.exitCode = 1;
      return;
    }

    const password = await preguntarPassword('Contraseña (mínimo 8 caracteres): ');
    const repetida = await preguntarPassword('Repetir contraseña: ');

    if (password !== repetida) {
      console.error('Las contraseñas no coinciden.');
      process.exitCode = 1;
      return;
    }

    const hash = await hashPassword(password);

    const { rows } = await client.query(
      `INSERT INTO sesuveca.usuario (nombre, email, rol, password_hash)
       VALUES ($1, lower($2), $3, $4)
       RETURNING id, nombre, email, rol`,
      [nombre, email, rol, hash],
    );

    console.log(`✓ ${rows[0].rol} creado: ${rows[0].nombre} <${rows[0].email}>`);
  } catch (err) {
    if (err.code === '23505') {
      console.error(`Ya existe un usuario con el email ${email}.`);
    } else {
      console.error(err.message);
    }
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
