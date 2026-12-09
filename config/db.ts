import mongoose from "mongoose";
require("dotenv").config();

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    console.error("MONGO_URI is not configured");
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri);
    console.log("Database Connected");
  } catch (err) {
    console.log("Could not connect to MongoDB");
    console.log(err);
    process.exit(1);
  }
};

export default connectDB;
