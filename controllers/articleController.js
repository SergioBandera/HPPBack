const { response } = require("express");
const Articles = require("../models/Article");

const getAll = async (req, res = response) => {
  try {
    const articlesList = await Articles.find();
    if (articlesList) {
      return res.json({
        ok: true,
        articlesList,
      });
    } else {
      return res.status(500).json({
        ok: false,
        msg: "Error no hay datos",
      });
    }
  } catch (error) {
    console.log(error);
  }
};

const getOne = async (req, res = response) => {
  try {
    const articlesList = await Articles.findOne({ id });
    if (articlesList) {
      return res.json({
        ok: true,
        articlesList,
      });
    } else {
      return res.json({
        ok: false,
        msg: "No existe ningun item con este id",
      });
    }
  } catch (error) {
    console.log(error);
  }
};

const addNew = async (req, res = response) => {
  const { name, quantity } = req.body;
  if (name === undefined) {
    return res.status(400).json({
      ok: false,
      msg: "Necesita introducir un nombre",
    });
  }
  res.json({ name, email });
};

module.exports = { getAll, addNew, getOne };
