require("dotenv").config();
const express = require("express");
const cors = require("cors");
const dbConnect = require("./config/mongo");

const port = process.env.PORT;

const app = express();

app.use(cors());
dbConnect();

//lectura y parseo del body
app.use(express.json());

//Rutas

app.use("/articles", require("./routes/articles"));
app.use("/families", require("./routes/families"));
app.use("/invoices", require("./routes/invoices"));

app.listen(port, () => {
  console.log(`http://localhost:${port}`);
});
