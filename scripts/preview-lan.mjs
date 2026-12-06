import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { preview } from 'vite'

const certDir = '.lan-certs'

async function main() {
  const cert = readFileSync(join(certDir, 'cert.pem'))
  const key = readFileSync(join(certDir, 'key.pem'))
  const server = await preview({
    preview: { host: '0.0.0.0', https: { cert, key } },
  })
  server.printUrls()
}

main().catch((error) => {
  if (error.code === 'ENOENT') {
    console.error('缺少构建产物或 HTTPS 证书。请按 README 的「手机和平板」章节配置。')
  } else {
    console.error(error)
  }
  process.exitCode = 1
})
