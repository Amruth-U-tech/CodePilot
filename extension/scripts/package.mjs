// Build the extension for a CodePilot server and zip it for testers.
//   npm run package -- https://codepilot-api.onrender.com
// Writes ../output/release/codepilot-extension-<version>.zip (Load unpacked after unzipping).
import {execSync} from 'node:child_process'
import {mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'

const server = (process.argv[2] ?? '').replace(/\/$/, '')
// The extension may only talk to these (manifest host permissions and connect-src).
if (!/^https:\/\/[a-z0-9-]+\.onrender\.com$|^http:\/\/127\.0\.0\.1:8765$/.test(server)) {
  console.error('Usage: npm run package -- https://<service>.onrender.com   (or http://127.0.0.1:8765)')
  process.exit(1)
}
execSync('npm run build', {stdio: 'inherit', env: {...process.env, CODEPILOT_API: server}})

async function files(dir, base = dir) {
  const out = []
  for (const name of (await readdir(dir)).sort()) {
    const full = path.join(dir, name)
    if ((await stat(full)).isDirectory()) out.push(...await files(full, base))
    else out.push({name: path.relative(base, full).split(path.sep).join('/'), data: await readFile(full)})
  }
  return out
}
/** A standard ZIP (deflate) written with Node's zlib: no extra dependency. */
function zip(entries, when = new Date()) {
  // MS-DOS date and time, as ZIP stores them.
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2)
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()
  const locals = [], central = []
  let offset = 0
  for (const {name, data} of entries) {
    const packed = zlib.deflateRawSync(data, {level: 9})
    const nameBytes = Buffer.from(name, 'utf8')
    const crc = zlib.crc32(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8)
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc >>> 0, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(nameBytes.length, 26); head.writeUInt16LE(0, 28)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8); dir.writeUInt16LE(8, 10)
    dir.writeUInt16LE(time, 12); dir.writeUInt16LE(date, 14); dir.writeUInt32LE(crc >>> 0, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBytes.length, 28); dir.writeUInt32LE(offset, 42)
    locals.push(head, nameBytes, packed)
    central.push(dir, nameBytes)
    offset += head.length + nameBytes.length + packed.length
  }
  const size = central.reduce((s, b) => s + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...central, end])
}

const {version} = JSON.parse(await readFile('manifest.json', 'utf8'))
const release = path.resolve('../output/release')
await mkdir(release, {recursive: true})
const target = path.join(release, `codepilot-extension-${version}.zip`)
const entries = await files(path.resolve('dist'))
await writeFile(target, zip(entries))
console.log(`\nPackaged ${entries.length} files for ${server}\n-> ${target}\nTesters: unzip, open chrome://extensions, turn on Developer mode, Load unpacked, pick the folder.`)
