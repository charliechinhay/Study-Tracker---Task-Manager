import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongo;

const MONGO_VERSION = "8.0.4"

export const connectTestDb = async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: MONGO_VERSION } });
    await mongoose.connect(mongo.getUri());
    // crea gli indici dei modelli (unique email e altri indici definiti negli schemi)
    await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
};

// svuota tutte le collezioni tra un test e l'altro, ogni test parte pulito
export const clearTestDb = async () => {
    const collections = Object.values(mongoose.connection.collections);
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
};

export const closeTestDb = async () => {
    await mongoose.disconnect();
    await mongo?.stop();
};