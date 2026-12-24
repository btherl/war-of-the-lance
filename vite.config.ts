import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { RdosDisk } from './src/original/rdos.ts';
import { screenFont } from './src/ui/screen-font.ts';

/**
 * Development only: serves the disk images named in local.config.json at /disks/disk1–3.dsk,
 * where the built page finds the copies tools/build-site.mjs puts on the site (../disks/,
 * beside play/), and the titles' font made from the scenario disk at /wotl-screen.ttf, where the
 * built page finds the file tools/build-site.mjs makes beside it. (Never in a build.)
 */
function localOriginals(): Plugin {
  return {
    name: 'local-originals',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/disks', (req, res, next) => {
        const key = (req.url ?? '').replace(/^\//, '').replace(/\.dsk$/, '') as 'disk1' | 'disk2' | 'disk3';
        if (!fs.existsSync('local.config.json')) return next();
        const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
        const file = config.disks?.[key];
        if (!file) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(fs.readFileSync(path.join(config.originalsDir, file)));
      });
      server.middlewares.use('/wotl-screen.ttf', (_req, res, next) => {
        if (!fs.existsSync('local.config.json')) return next();
        const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
        const disk = new RdosDisk(fs.readFileSync(path.join(config.originalsDir, config.disks.disk1)));
        res.setHeader('Content-Type', 'font/ttf');
        res.end(screenFont(disk.file('ROPE.CHR')));
      });
    },
  };
}

export default defineConfig({ plugins: [localOriginals()] });
