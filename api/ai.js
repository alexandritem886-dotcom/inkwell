import { handleNode } from '../server/aiProxy.mjs';

export default async function handler(req, res) {
  return handleNode(req, res, process.env);
}
