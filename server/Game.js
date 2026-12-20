import mongoose from 'mongoose';

const PlayerSchema = new mongoose.Schema({ name: String, token: String, uid: { type: String, index: true } }, { _id: false });

const GameSchema = new mongoose.Schema(
  {
    code: { type: String, unique: true, index: true },
    type: { type: String, enum: ['pool', 'snooker'], required: true },
    players: [PlayerSchema],
    status: { type: String, enum: ['waiting', 'playing', 'over'], default: 'waiting' },
    state: mongoose.Schema.Types.Mixed,     // full table state (balls, turn, scores...)
    lastShot: mongoose.Schema.Types.Mixed,  // { by, version, shot, startState } for opponent replay
    version: { type: Number, default: 0 },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 3 * 24 * 3600 * 1000) },
  },
  { timestamps: true, minimize: false }
);
GameSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // auto-delete old games

export default mongoose.models.Game || mongoose.model('Game', GameSchema);
