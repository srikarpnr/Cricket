import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const { ObjectId, Mixed } = Schema.Types;

export const User = model('User', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
  passwordHash: { type: String, required: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
}, { timestamps: true }));

export const Match = model('Match', new Schema({
  _id: String,
  title: { type: String, required: true },
  venue: String,
  overs: { type: Number, required: true },
  teams: [{ _id: false, name: String, short: String, players: [String] }],
}, { timestamps: true }));

const ballSchema = new Schema({
  matchId: { type: String, required: true },
  seq: { type: Number, required: true },
  game: { type: Number, required: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true },
  ball: { type: Number, required: true },
  label: String,
  battingTeam: String,
  bowlingTeam: String,
  striker: String,
  nonStriker: String,
  bowler: String,
  runs: { type: Number, default: 0 },
  extras: { type: Number, default: 0 },
  extraType: { type: String, enum: ['wide', 'noball', 'bye', 'legbye', null], default: null },
  legal: { type: Boolean, required: true },
  wicket: { type: Mixed, default: null },
  endOfOver: { type: Boolean, default: false },
  endOfInnings: { type: Boolean, default: false },
  endOfGame: { type: Boolean, default: false },
  score: Mixed,
  crease: Mixed,
  result: String,
  commentary: String,
  commentarySource: String,
  ts: { type: Date, default: Date.now },
});
// The unique (matchId, seq) index is what makes seq a safe replay cursor: no gaps can be hidden by duplicates.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, game: 1, innings: 1, over: 1 });
export const Ball = model('Ball', ballSchema);

const predictionSchema = new Schema({
  matchId: { type: String, required: true },
  game: { type: Number, required: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true },
  bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
  userId: { type: ObjectId, ref: 'User', required: true },
  userName: String,
  status: { type: String, enum: ['pending', 'scored', 'void'], default: 'pending' },
  points: { type: Number, default: 0 },
  actualRuns: Number,
  createdAt: { type: Date, default: Date.now },
});
// One prediction per fan per over is enforced by the database, so two racing requests cannot both win.
predictionSchema.index({ matchId: 1, game: 1, innings: 1, over: 1, userId: 1 }, { unique: true });
predictionSchema.index({ matchId: 1, status: 1, userId: 1 });
export const Prediction = model('Prediction', predictionSchema);

const chatSchema = new Schema({
  matchId: { type: String, required: true },
  userId: { type: ObjectId, ref: 'User', required: true },
  userName: String,
  text: { type: String, required: true, maxlength: 280 },
  status: { type: String, enum: ['ok', 'blocked'], default: 'ok' },
  reason: String,
  createdAt: { type: Date, default: Date.now },
});
chatSchema.index({ matchId: 1, status: 1, createdAt: -1 });
export const ChatMessage = model('ChatMessage', chatSchema);

const summarySchema = new Schema({
  matchId: { type: String, required: true },
  game: Number,
  innings: Number,
  summary: String,
  highlights: [String],
  source: String,
}, { timestamps: true });
summarySchema.index({ matchId: 1, game: 1, innings: 1 }, { unique: true });
export const Summary = model('Summary', summarySchema);

// Leader election for the simulator: whoever holds an unexpired lease is the only writer of balls.
export const Lease = model('Lease', new Schema({
  _id: String,
  owner: String,
  expiresAt: Date,
}));

export const PushSub = model('PushSub', new Schema({
  endpoint: { type: String, required: true, unique: true },
  keys: { p256dh: String, auth: String },
  matchId: String,
}, { timestamps: true }));
