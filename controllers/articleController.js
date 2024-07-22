const { response } = require("express");
const { check, validationResult } = require("express-validator");
const { getOne: getOneFamily } = require("./familyController");
const Article = require("../models/Article");
const Family = require("../models/Family");

const validateArticle = [
  check("code", "Todos los campos son obligatorios").not().isEmpty(),
  check("name", "Todos los campos son obligatorios").not().isEmpty(),
  check("date", "Todos los campos son obligatorios").not().isEmpty(),
  check("isStock", "Todos los campos son obligatorios").not().isEmpty(),
  check("articlePriceNoTax", "Todos los campos son obligatorios")
    .not()
    .isEmpty(),
  check("articlePriceWithTax", "Todos los campos son obligatorios")
    .not()
    .isEmpty(),
  check("sellFullPrice", "Todos los campos son obligatorios").not().isEmpty(),
  check("sellPriceNoTax", "Todos los campos son obligatorios").not().isEmpty(),
  check("description", "Todos los campos son obligatorios").not().isEmpty(),
];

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
  const { code } = req.body;
  const verifyFamily = await Family.findOne({ code });

  if (verifyFamily) {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        ok: false,
        errors: errors.array(),
      });
    }
  } else {
    return res.status(400).json({
      ok: false,
      msg: "El código de proveedor no existe",
    });
  }
  try {
    const payload = req.body;
    const newArticle = new Article(payload);
    const savedArticle = await newArticle.save();
    return res.status(201).json({
      ok: true,
      msg: "Registro añadido con éxito",
      data: savedArticle,
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      msg: "Hubo un error al añadir el registro",
    });
  }
};

module.exports = { getAll, getOne, validateArticle, addNew };
