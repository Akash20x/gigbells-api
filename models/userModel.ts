import mongoose, { Document, Schema, Types } from "mongoose";

export interface IUser extends Document<Types.ObjectId> {
  name: string;
  email: string;
  userName: string;
  password?: string;
  googleId?: string;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    userName: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: false,
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },
  },
  { timestamps: true },
);

const User = mongoose.model<IUser>("user", userSchema);

export default User;
