import mongoose from 'mongoose';

// Lightweight device identity: no passwords. `uid` doubles as the shareable friend code; `key` is the secret.
const UserSchema = new mongoose.Schema(
  {
    uid: { type: String, unique: true, index: true },
    key: { type: String, required: true },
    username: { type: String, unique: true, sparse: true, index: true }, // lowercase login name
    passHash: String, // scrypt "salt:hash"
    name: { type: String, default: 'Player' },
    friends: { type: [String], default: [] },
    lastSeen: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const User = mongoose.models.User || mongoose.model('User', UserSchema);

const InviteSchema = new mongoose.Schema(
  {
    from: { type: String, index: true },
    fromName: String,
    to: { type: String, index: true },
    type: { type: String, enum: ['pool', 'snooker'] },
    code: String, // game code
    status: { type: String, enum: ['pending', 'accepted', 'declined'], default: 'pending' },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 3600 * 1000) },
  },
  { timestamps: true }
);
InviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Invite = mongoose.models.Invite || mongoose.model('Invite', InviteSchema);
