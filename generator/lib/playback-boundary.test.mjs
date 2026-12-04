import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('the CI graph rejects resolved presentation imports from player/storage, including lazy imports', () => {
    const project = fileURLToPath(new URL('../../', import.meta.url));
    const dir = mkdtempSync(path.join(tmpdir(), 'musicfree-boundary-'));
    const put = (file, source) => {
        const dest = path.join(dir, file);
        mkdirSync(path.dirname(dest), {recursive: true});
        writeFileSync(dest, source);
    };
    try {
        mkdirSync(path.join(dir, 'generator'));
        const audit = path.join(dir, 'generator/audit-runtime-cycles.mjs');
        copyFileSync(path.join(project, 'generator/audit-runtime-cycles.mjs'), audit);
        symlinkSync(path.join(project, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
        put('src/pages/player.ts', 'export interface Props { playing: boolean }');
        put('src/components/panels/index.ts', 'export default 1');
        put('src/core/router/index.ts', 'import "@/pages/player"');
        put('src/core/trackPlayer/main.ts', 'import type {Props} from "@/pages/player"; export type Data = Props');
        execFileSync(process.execPath, [audit]);
        put('src/core/trackPlayer/main.ts', 'export const open = () => import("../../pages/player")');
        put('src/utils/keyValueStore/read.ts', 'export const dialog = require("@/components/panels")');
        const failure = spawnSync(process.execPath, [audit], {encoding: 'utf8'});
        assert.equal(failure.status, 1);
        assert.match(failure.stderr, /trackPlayer\/main.ts -> pages\/player.ts/);
        assert.match(failure.stderr, /keyValueStore\/read.ts -> components\/panels\/index.ts/);
    } finally {
        rmSync(dir, {recursive: true, force: true});
    }
});
