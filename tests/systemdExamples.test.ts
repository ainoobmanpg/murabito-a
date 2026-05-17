import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function readSystemdExample(fileName: string): string {
  return readFileSync(path.join(process.cwd(), 'deploy', 'systemd', fileName), 'utf8');
}

describe('systemd examples', () => {
  it('keeps secrets in an environment file and runs the bot with restart protection', () => {
    const service = readSystemdExample('murabito-a.service');

    expect(service).toContain('EnvironmentFile=/etc/murabito-a/murabito-a.env');
    expect(service).toContain(
      'ExecStart=/usr/bin/env NODE_ENV=production DATABASE_PATH=/var/lib/murabito-a/bot.sqlite /usr/bin/node /opt/murabito-a/dist/index.js',
    );
    expect(service).toContain('Restart=on-failure');
    expect(service).toContain('UMask=0077');
    expect(service).not.toContain('DISCORD_TOKEN=');
  });

  it('documents a daily backup timer with retention and private file permissions', () => {
    const backupService = readSystemdExample('murabito-a-backup.service');
    const timer = readSystemdExample('murabito-a-backup.timer');

    expect(backupService).toContain(
      'ExecStart=/usr/bin/env NODE_ENV=production DATABASE_PATH=/var/lib/murabito-a/bot.sqlite /usr/bin/npm run db:backup -- --out /var/backups/murabito-a --keep 30',
    );
    expect(backupService).toContain('EnvironmentFile=/etc/murabito-a/murabito-a.env');
    expect(backupService).toContain('UMask=0077');
    expect(backupService).not.toContain('DISCORD_TOKEN=');
    expect(timer).toContain('OnCalendar=*-*-* 04:15:00');
    expect(timer).toContain('Persistent=true');
    expect(timer).toContain('Unit=murabito-a-backup.service');
  });

  it('requires the production database path in the environment file contract', () => {
    const readme = readSystemdExample('README.md');

    expect(readme).toContain('DATABASE_PATH=/var/lib/murabito-a/bot.sqlite');
    expect(readme).toContain('EnvironmentFile');
  });
});
