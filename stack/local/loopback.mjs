// Loaded into every Node service when the product runs without Docker (node --import). In Docker each port is
// published to this computer only; a service started directly listens on every address, so anyone on the same
// network could reach it, and the sign-in stand-in lets anyone be anyone. This keeps every server on 127.0.0.1.
import { Server } from 'node:net';

const listen = Server.prototype.listen;
const HOST = '127.0.0.1';

Server.prototype.listen = function (...args) {
  const [first, second] = args;
  if (typeof first === 'object' && first !== null && !first.fd && first.port !== undefined) {
    args[0] = { ...first, host: HOST };
  } else if (typeof first === 'number' || (typeof first === 'string' && /^\d+$/.test(first)) || first === undefined) {
    if (typeof second === 'string') args[1] = HOST;
    else args.splice(1, 0, HOST);
    if (first === undefined) args[0] = 0;
  }
  return listen.apply(this, args);
};
