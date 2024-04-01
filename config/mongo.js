const mongoose = require("mongoose");

const dbConnect = async () => {
  try {
    await mongoose.connect(
      `${process.env.DB_URI}${process.env.PORT}${process.env.BBDD}`
    );
    // DB_URI + PORT + BBDD)
    console.log("**** CONEXION CORRECTA ****");
  } catch (error) {
    console.log(error);
    throw new Error(error, "**** ERROR DE CONEXION ****");
  }
};

module.exports = dbConnect;
