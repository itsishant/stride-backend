import mongoose from 'mongoose';
import { createApp } from './app.js';
import { config } from './config.js';

try {
  await mongoose.connect(config.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await Promise.all(Object.values(mongoose.models).map((Model) => Model.init()));
} catch (error) {
  console.error('Could not connect to MongoDB:', error.message);
  process.exit(1);
}

const server = createApp().listen(config.PORT, (error) => {
  if (error) {
    console.error('Could not start the server:', error.message);
    process.exit(1);
  }
  console.log(`API ready on port ${config.PORT}`);
});

const stop = () => {
  server.close(async () => {
    await mongoose.disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};

process.on('SIGTERM', stop);
process.on('SIGINT', stop);
