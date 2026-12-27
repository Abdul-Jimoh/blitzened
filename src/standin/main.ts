import { GatewayModel } from '../model/gateway'
import { standinServer } from './server'

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)
standinServer((onStatus) => new GatewayModel(onStatus), log).listen(8080, '0.0.0.0', () => log('ready'))
