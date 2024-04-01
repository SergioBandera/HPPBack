const { Schema, model } = require("mongoose");

const FamilySchema = Schema({
  name: {
    type: String,
    require: true,
  },
  code: {
    type: String,
    require: true,
    unique: true,
  },
});

module.exports = model("Family", FamilySchema);
