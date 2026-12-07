const { execFileSync } = require('node:child_process')
const os = require('node:os')
const path = require('node:path')

const TOOL = process.env.SIGN_UNIVERSAL_BIN || path.join(os.homedir(), '.dotnet', 'tools', 'sign-universal')

module.exports = async function sign(configuration) {
  const file = configuration.path
  process.stdout.write(`[azure-sign] ${path.basename(file)}\n`)
  execFileSync(TOOL, [
    'sign', file,
    '--trusted-signing-endpoint', 'https://eus.codesigning.azure.net/',
    '--trusted-signing-account', 'kurtis-app-signing',
    '--trusted-signing-certificate-profile', 'electron-public',
    '--timestamper', 'http://timestamp.acs.microsoft.com'
  ], {
    stdio: 'inherit',
    env: { ...process.env, DOTNET_ROOT: path.join(os.homedir(), '.dotnet'),
           PATH: [path.join(os.homedir(), '.dotnet'), process.env.PATH].join(path.delimiter) }
  })
}
