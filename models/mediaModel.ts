import mongoose, { Document, Schema } from "mongoose";

interface IMedia extends Document {
  ownerId: mongoose.Types.ObjectId;
  publicId: string;
  url: string;
}

const mediaSchema = new Schema<IMedia>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "user",
      required: true,
      index: true,
    },
    publicId: { type: String, required: true, unique: true, trim: true },
    url: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

const Media = mongoose.model<IMedia>("Media", mediaSchema);

export default Media;
