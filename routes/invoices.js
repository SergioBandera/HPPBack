const { Router } = require("express");
const requireVerifactuApiKey = require("../middleware/verifactuApiKey");
const {
  create,
  getOne,
  getPdf,
  list,
  retry,
} = require("../controllers/invoiceController");

const router = Router();

router.use(requireVerifactuApiKey);
router.get("/", list);
router.post("/", create);
router.get("/:id/pdf", getPdf);
router.get("/:id", getOne);
router.post("/:id/retry", retry);

module.exports = router;
