import * as dynamo from './db.js';
import * as memory from './store-memory.js';

/** Where this service keeps its data: its own DynamoDB, unless UPKEEP_STORE=memory. */
export const { migrate, addRequest, listRequests, bookedOn, statsFor, claimKey, finishKey, releaseKey, weekPlan, openRequests, saveWeek } = process.env.UPKEEP_STORE === 'memory' ? memory : dynamo;
