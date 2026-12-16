import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
}

try {
  git('rev-parse', '--show-toplevel')
} catch {
  console.error('请先在项目目录运行 git init -b main。')
  process.exit(1)
}

const paths = [...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean))]
const tracked = new Set(git('ls-files', '-z', '--cached').split('\0').filter(Boolean))
const excluded = /^(?:\.env(?:\.|$)|\.local\/|node_modules\/|dist\/|release\/|test-results\/|playwright-report\/|public\/pdfjs\/)|\.(?:pem|key|pfx|p12|sqlite(?:-.*)?|db|paperlens|pptx?)$/i
const binary = /\.(?:png|ico|pdf)$/i
const credential = /\b(?:sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16})\b|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/
const findings = []

// Also look for locally configured keys without including their values in output.
let localKeys = []
try {
  localKeys = readFileSync('.env', 'utf8').split(/\r?\n/).flatMap((line) => {
    const match = /^\s*[A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD)\s*=\s*(.+?)\s*$/.exec(line)
    const value = match?.[1].replace(/^['"]|['"]$/g, '')
    return value && value.length >= 16 ? [value] : []
  })
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

function inspect(path, buffer, version) {
  if (buffer.length > 50 * 1024 * 1024) findings.push(`${path} · ${version} · 文件超过 50 MiB，请检查是否应放入 Releases。`)
  if (binary.test(path)) return
  const text = buffer.toString('utf8')
  if (credential.test(text) || localKeys.some((key) => text.includes(key))) {
    findings.push(`${path} · ${version} · 检测到疑似密钥，请在本地检查。`)
  }
  if (/C:[\\/]+Users[\\/]+(?!Public\b|YourName\b|USERNAME\b)[^\s"'<>]+/i.test(text)) {
    findings.push(`${path} · ${version} · 检测到本机用户目录，请改用通用路径。`)
  }
}

for (const path of paths) {
  if ((excluded.test(path) && path !== '.env.example') || (/\.pdf$/i.test(path) && path !== 'public/reading-sample.pdf')) {
    findings.push(`${path} · 文件属于私人配置、文献或生成物。`)
    continue
  }
  try {
    if (statSync(path).isFile()) inspect(path, readFileSync(path), '工作区')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (tracked.has(path)) {
    const contents = execFileSync('git', ['show', `:${path}`], { maxBuffer: 64 * 1024 * 1024 })
    inspect(path, contents, '暂存版本')
  }
}

if (findings.length) {
  console.error(findings.join('\n'))
  process.exit(1)
}
console.log(`通过发布文件检查，共 ${paths.length} 个文件。密钥值未输出。`)
console.log('请保留 LICENSE、NOTICE 和第三方声明，并检查首个提交的邮箱。')
