import mongoose, { Schema, Document } from "mongoose";

interface Image {
  name: string;
  url: string;
}

interface Card {
  style: string;
  color: string;
  size: string;
  body: string;
  bodyPos?: "top" | "bottom";
  opacity: number;
  url: string;
  image: string;
  mediaKind?: "image" | "gif";
  isSubPage: boolean;
  subPage: {
    description: string;
    functionality: string;
    tags: string[];
    link: {
      code: string;
      live: string;
    };
    images: Image[];
  };
}

interface Collection {
  name: string;
  cards: Card[];
  isPublished: boolean;
}

interface IPortfolio extends Document {
  userName: string;
  collections: Collection[];
}

const imageSchema = new Schema<Image>({
  name: { type: String },
  url: { type: String },
});

const cardSchema = new Schema<Card>({
  style: { type: String },
  color: { type: String },
  size: { type: String },
  body: { type: String },
  bodyPos: { type: String, enum: ["top", "bottom"] },
  opacity: { type: Number },
  url: { type: String },
  image: { type: String },
  mediaKind: { type: String, enum: ["image", "gif"] },
  isSubPage: { type: Boolean },
  subPage: {
    description: { type: String },
    functionality: { type: String },
    tags: { type: [String] },
    link: {
      code: { type: String },
      live: { type: String },
    },
    images: { type: [imageSchema] },
  },
});

const collectionSchema = new Schema<Collection>({
  name: { type: String },
  cards: { type: [cardSchema] },
  isPublished: { type: Boolean, default: true },
});

const portfolioSchema = new Schema<IPortfolio>(
  {
    userName: { type: String, required: true, unique: true, trim: true },
    collections: { type: [collectionSchema] },
  },
  {
    timestamps: true,
  },
);

const Portfolio = mongoose.model<IPortfolio>("Portfolio", portfolioSchema);

export default Portfolio;
