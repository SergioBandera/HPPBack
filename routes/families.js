const { Router } = require("express");
const router = Router();

const { getAll, addNew, getOne } = require("../controllers/familyController");

router.get("/", getAll);

router.post("/addNew", addNew);

router.post("/getOne", getOne);

module.exports = router;
