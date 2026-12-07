const { Schema, model } = require("mongoose");

const InvoiceLineSchema = new Schema(
  {
    description: { type: String, required: true },
    quantity: { type: Number, required: true },
    unitPrice: { type: Number, required: true },
    vatRate: { type: Number, required: true },
    baseAmount: { type: Number, required: true },
    vatAmount: { type: Number, required: true },
  },
  { _id: false }
);

const InvoiceSchema = new Schema(
  {
    sequence: { type: Number, required: true, unique: true },
    invoiceType: { type: String, enum: ["F1"], required: true },
    number: { type: String, required: true, unique: true },
    issueDate: { type: String, required: true },
    description: { type: String, required: true },
    issuer: {
      name: { type: String, required: true },
      nif: { type: String, required: true },
      address: { type: String, required: true },
    },
    customer: {
      name: { type: String, required: true },
      nif: { type: String, required: true },
      address: { type: String, required: true },
    },
    lines: { type: [InvoiceLineSchema], required: true },
    vatBreakdown: [
      {
        _id: false,
        rate: { type: Number, required: true },
        baseAmount: { type: Number, required: true },
        vatAmount: { type: Number, required: true },
      },
    ],
    vatTotal: { type: Number, required: true },
    total: { type: Number, required: true },
    qrUrl: { type: String, required: true },
    record: {
      version: { type: String, required: true },
      generatedAt: { type: String, required: true },
      previousInvoiceId: { type: Schema.Types.ObjectId, default: null },
      previousHash: { type: String, default: "" },
      hashInput: { type: String, required: true },
      hash: { type: String, required: true },
      soapEnvelope: { type: String, required: true, select: false },
    },
    submission: {
      status: {
        type: String,
        enum: ["pending", "accepted", "accepted_with_errors", "rejected"],
        required: true,
        default: "pending",
      },
      submittedAt: { type: Date, default: null },
      response: { type: Schema.Types.Mixed, default: null },
      lastError: { type: String, default: null },
    },
    pdf: { type: Buffer, required: true, select: false },
  },
  { timestamps: true }
);

module.exports = model("Invoice", InvoiceSchema);
