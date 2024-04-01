const { Schema, model } = require("mongoose");

const ArticleSchema = Schema({
  name: {
    type: String,
    require: true,
  },
  quantity: {
    type: String,
  },
});

module.exports = model("Article", ArticleSchema);
