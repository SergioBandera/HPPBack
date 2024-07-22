const { Schema, model } = require("mongoose");

const ArticleSchema = Schema({
  code: {
    type: String,
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  date: {
    type: String,
    required: true,
  },
  isStock: {
    type: Boolean,
    required: true,
  },
  stock: {
    type: Number,
  },
  minStock: {
    type: Number,
  },
  articlePriceNoTax: {
    type: Number,
    required: true,
  },
  articlePriceWithTax: {
    type: Number,
    required: true,
  },
  sellFullPrice: {
    type: Number,
    required: true,
  },
  sellPriceNoTax: {
    type: Number,
    required: true,
  },
  description: {
    type: String,
    required: true,
  },
});

module.exports = model("Article", ArticleSchema);
