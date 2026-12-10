import { pbkdf2Sync, randomBytes } from 'node:crypto'

const password = randomBytes(24).toString('base64url')
const salt = randomBytes(16)
const hash = pbkdf2Sync(password, salt, 100_000, 32, 'sha256')
console.log('Save this password in your password manager: ' + password)
console.log('Set the Worker secret OWNER_PASSWORD_HASH to: pbkdf2-sha256$100000$' + salt.toString('hex') + '$' + hash.toString('hex'))
