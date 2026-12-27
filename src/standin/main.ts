import { liveModel } from '../model/live'
import { standinServer } from './server'

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`)
standinServer(liveModel, log).listen(8080, '0.0.0.0', () => log('ready'))
