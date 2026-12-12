import serverless from 'serverless-http';
import { createApp } from '../../src/server/app.ts';

const app = createApp();
const serverlessHandler = serverless(app);

export const handler = async (
  event: Parameters<typeof serverlessHandler>[0],
  context: Parameters<typeof serverlessHandler>[1]
) => {
  return serverlessHandler(event, context);
};
