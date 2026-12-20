import mongoose from 'mongoose';

// Cache the connection across serverless invocations
const cached = globalThis._mongoose || (globalThis._mongoose = { conn: null, promise: null });

export async function connectDB() {
  if (cached.conn) return cached.conn;
  if (!cached.promise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI is not set');
    cached.promise = mongoose.connect(uri, { bufferCommands: false, serverSelectionTimeoutMS: 8000 })
      .catch((e) => { cached.promise = null; throw e; }); // don't cache a failed connection: retry next request
  }
  cached.conn = await cached.promise;
  return cached.conn;
}
