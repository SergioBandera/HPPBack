const { Router } = require("express");
const router = Router();

const {
  getAll,
  getOne,
  validateArticle,
  addNew,
} = require("../controllers/articleController");

router.get("/", getAll);

router.post("/addNew", validateArticle, addNew);

router.post("/getOne", getOne);

module.exports = router;
