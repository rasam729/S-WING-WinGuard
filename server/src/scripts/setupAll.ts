/**
 * Master Database Setup Script for WinGuard
 * Automatically executes schema migrations, extensions, tables, sample data, and test users.
 */

import * as dotenv from 'dotenv';
import * as path from 'path';

// Load .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import { pool } from '../config/postgres';
import * as fs from 'fs';
import bcrypt from 'bcrypt';

async function executeSqlFile(filePath: string, label: string) {
  if (!fs.existsSync(filePath)) {
    console.log(`⚠️  File not found: ${filePath}`);
    return;
  }

  console.log(`\n📝 Running ${label}...`);
  const sql = fs.readFileSync(filePath, 'utf8');

  const client = await pool.connect();
  try {
    await client.query(sql);
    console.log(`✓ ${label} completed successfully.`);
  } catch (err: any) {
    console.log(`   Batch query had notice: ${err.message}. Trying statement fallback...`);
    // Split by semicolons that are at the end of lines
    const statements = sql
      .split(/;\s*$/m)
      .map(s => s.trim())
      .filter(s => s.length > 0 && !s.startsWith('--'));

    for (const statement of statements) {
      if (statement.startsWith('--') || statement === ';') continue;
      try {
        await client.query(statement);
      } catch (innerErr: any) {
        const msg = innerErr.message || '';
        if (
          msg.includes('already exists') ||
          msg.includes('duplicate key') ||
          msg.includes('duplicate column') ||
          msg.includes('multiple primary keys')
        ) {
          continue;
        }
        console.warn(`   ⚠️ Warning [${statement.substring(0, 40).replace(/\n/g, ' ')}...]: ${msg}`);
      }
    }
    console.log(`✓ ${label} fallback completed.`);
  } finally {
    client.release();
  }
}

async function createUsers() {
  console.log('\n👤 Creating test users...');
  const users = [
    { email: 'citizen@winguard.com', password: 'citizen123', fullName: 'Test Citizen', role: 'citizen' },
    { email: 'official@bengaluru.gov.in', password: 'official123', fullName: 'Safety Official', role: 'official' },
    { email: 'admin@winguard.com', password: 'admin123', fullName: 'System Administrator', role: 'official' }
  ];

  const client = await pool.connect();
  try {
    for (const u of users) {
      try {
        const existing = await client.query('SELECT user_id FROM users WHERE email = $1', [u.email]);
        const hash = await bcrypt.hash(u.password, 10);
        if (existing.rows.length > 0) {
          await client.query('UPDATE users SET password_hash = $1, role = $2, full_name = $3 WHERE email = $4', [
            hash,
            u.role,
            u.fullName,
            u.email
          ]);
          console.log(`   ✓ Updated user: ${u.email}`);
        } else {
          await client.query(
            'INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4)',
            [u.email, hash, u.fullName, u.role]
          );
          console.log(`   ✓ Created new user: ${u.email} (${u.role})`);
        }
      } catch (e: any) {
        console.error(`   ❌ Failed to create user ${u.email}:`, e.message);
      }
    }
  } finally {
    client.release();
  }
}

async function verifyTables() {
  console.log('\n📊 Verifying database tables...');
  const tables = [
    'users',
    'departments',
    'reports',
    'budgets',
    'simulations',
    'contractors',
    'executive_engineers',
    'infrastructure',
    'notifications',
    'crime_analytics'
  ];

  const client = await pool.connect();
  try {
    for (const table of tables) {
      try {
        const res = await client.query(`SELECT COUNT(*) as count FROM ${table}`);
        console.log(`   ✓ ${table.padEnd(25)} : ${res.rows[0].count} records`);
      } catch (e: any) {
        console.log(`   ⚠️  ${table.padEnd(25)} : not ready (${e.message})`);
      }
    }
  } finally {
    client.release();
  }
}

async function main() {
  try {
    console.log('==============================================');
    console.log('   WinGuard Database Automated Initializer    ');
    console.log('==============================================');

    console.log('\n🔌 Testing database connection...');
    const client = await pool.connect();
    console.log('✓ Successfully connected to PostgreSQL database!');

    // Test PostGIS
    try {
      await client.query('CREATE EXTENSION IF NOT EXISTS postgis');
      const versionRes = await client.query('SELECT PostGIS_Version()');
      console.log(`✓ PostGIS extension verified: ${versionRes.rows[0].postgis_version}`);
    } catch (e: any) {
      console.error('❌ PostGIS check failed:', e.message);
      throw e;
    } finally {
      client.release();
    }

    const baseSqlDir = path.resolve(__dirname, '../../../database/sql');

    // Run SQL files in proper dependency order
    await executeSqlFile(path.join(baseSqlDir, 'init-cloud-db.sql'), 'Cloud Schema & Core Tables');
    await executeSqlFile(path.join(baseSqlDir, 'database-enhancements.sql'), 'Digital Twin & Simulation Schema');
    await executeSqlFile(path.join(baseSqlDir, 'create_users_table.sql'), 'Users & Sessions Schema');
    await executeSqlFile(path.join(baseSqlDir, 'comprehensive-enhancements.sql'), 'Comprehensive Enhancements');
    await executeSqlFile(path.join(baseSqlDir, 'add-infrastructure-table.sql'), 'Infrastructure Schema');
    await executeSqlFile(path.join(baseSqlDir, 'add-notifications-table.sql'), 'Notifications Schema');
    await executeSqlFile(path.join(baseSqlDir, 'global-sample-data.sql'), 'Global Sample Data');

    // Create / update test users
    await createUsers();

    // Verify
    await verifyTables();

    console.log('\n==============================================');
    console.log('✅ All database setup tasks completed successfully!');
    console.log('==============================================\n');
    process.exit(0);
  } catch (err: any) {
    console.error('\n❌ Database setup encountered an error:', err.message || err);
    process.exit(1);
  }
}

main();
