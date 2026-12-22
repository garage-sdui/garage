import * as dynamo from './db.js';
import * as memory from './store-memory.js';

/** Where this service keeps its data: its own DynamoDB, unless FUEL_STORE=memory. */
export const { migrate, addLog, logsOf, logsOfVehicle, saveDraft, readDraft, dropDraft, keepStations, keptStations, claimKey, finishKey, releaseKey } = process.env.FUEL_STORE === 'memory' ? memory : dynamo;
