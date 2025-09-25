import mongoose, { Schema, Document } from "mongoose";

export async function connectDB() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    console.warn("MONGO_URI not set; skipping MongoDB connection");
    return;
  }
  try {
    // Reuse existing connection in serverless environments where the
    // function container may be reused between invocations.
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      console.log("MongoDB already connected (reused)");
      return;
    }

    await mongoose.connect(uri, {
      // modern mongoose defaults are fine; add a reasonable server selection timeout
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
    } as any);
    console.log("Connected to MongoDB");
  } catch (err) {
    console.error("MongoDB connection error:", err);
    throw err;
  }
}

// Schemas
const MessageSchema = new Schema({
  _id: { type: String },
  text: { type: String, required: true },
  fromId: { type: String, default: null },
  ts: { type: Number, default: () => Date.now() },
  readBy: { type: [String], default: [] },
  conversationId: { type: String, default: null },
});

const ConversationSchema = new Schema({
  name: { type: String },
  participantIds: { type: [String], default: [] },
  isGroup: { type: Boolean, default: false },
  messages: { type: [MessageSchema], default: [] },
});

const UserSchema = new Schema({
  _id: { type: String },
  name: String,
  email: { type: String, index: true, unique: true },
  passwordHash: String,
  role: { type: String, enum: ["admin", "member"], default: "member" },
  inbox: { type: [MessageSchema], default: [] },
  inboxMeta: { type: Schema.Types.Mixed, default: {} },
});

const JobSchema = new Schema({
  jobId: { type: String, index: true },
  ownerId: String,
  createdAt: Number,
  intervalSec: Number,
  linesPerTick: Number,
  targets: [String],
  textLines: [String],
  nextIndex: Number,
  status: { type: String, enum: ["running", "completed", "cancelled"] },
  queue: {
    type: [
      new Schema(
        {
          lineNumber: Number,
          line: String,
          userId: String,
          status: { type: String, enum: ["sent", "pending", "failed"], default: "pending" },
          sentAt: { type: Number },
        },
        { _id: false }
      ),
    ],
    default: [],
  },
});

const SalesSchema = new Schema({
  userId: { type: String, index: true, unique: true },
  counts: {
    silver: { type: Number, default: 0 },
    gold: { type: Number, default: 0 },
    platinium: { type: Number, default: 0 },
    diamond: { type: Number, default: 0 },
    ruby: { type: Number, default: 0 },
    sapphire: { type: Number, default: 0 },
  },
  history: {
    type: [
      new Schema(
        {
          ts: Number,
          tier: String,
          qty: { type: Number, default: 1 },
        },
        { _id: false },
      ),
    ],
    default: [],
  },
});

export const MessageModel = mongoose.model("Message", MessageSchema);
export const ConversationModel = mongoose.model(
  "Conversation",
  ConversationSchema,
);
export const UserModel = mongoose.model("User", UserSchema);
export const JobModel = mongoose.model("Job", JobSchema);
export const SalesModel = mongoose.model("Sales", SalesSchema);

export default mongoose;
