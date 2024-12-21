const { response } = require("express");
const Family = require("../models/Family");

const getAll = async (req, res = response) => {
  try {
    const familyList = await Family.find();
    if (familyList) {
      return res.json({
        ok: true,
        familyList,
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
    const { code } = req.body;
    const familyList = await Family.findOne({ code });
    if (familyList) {
      return res.json({
        ok: true,
        familyList,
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
  const { name, code } = req.body;
  try {
    if (!name || !code) {
      return res.status(400).json({
        ok: false,
        msg: "Necesita introducir nombre y código",
      });
    }
    const verifyCode = await Family.findOne({ code });
    if (verifyCode) {
      return res.status(400).json({
        ok: false,
        msg: "Ese código ya esta registrado",
      });
    }
    const newFamily = await Family.create(req.body);
    return res.status(201).json({
      ok: true,
      msg: "Registro añadido con éxito",
      data: newFamily,
    });
  } catch (error) {
    console.log("Ha habido un error");
  }
};

module.exports = { getAll, addNew, getOne };
