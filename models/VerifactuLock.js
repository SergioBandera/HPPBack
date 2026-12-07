const { Schema, model } = require("mongoose");

const VerifactuLockSchema = new Schema(
  {
    _id: { type: String, required: true },
    token: { type: String, default: null },
    leaseUntil: { type: Date, default: new Date(0) },
  },
  { versionKey: false }
);

module.exports = model("VerifactuLock", VerifactuLockSchema);
