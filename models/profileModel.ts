import mongoose, { Schema, Document } from "mongoose";
import {
  defaultPortfolioDesign,
  PortfolioDesign,
  portfolioDesigns,
} from "../utils/portfolioDesigns";

interface Social {
  platform: string;
  link: string;
}

interface Position {
  title: string;
  company: string;
  location: string;
  isCurrentPosition: boolean;
  startedAt: {
    month: string;
    year: string;
  };
  endedAt: {
    month: string;
    year: string;
  };
  description: string;
}

interface Education {
  title: string;
  location: string;
  startedAtYear: string;
  endedAtYear: string;
  description: string;
}

interface Service {
  name: string;
  feeType: string;
  fixedCost: {
    currency: string;
    cost: string;
    durationType: string;
  };
  skills: string[];
  description: string;
  deliverables: string;
}

interface IProfile extends Document {
  activeDesign: PortfolioDesign;
  name: string;
  description: string;
  skills: object;
  location: string;
  responseEmail: string;
  responseEmailVerified: boolean;
  pendingResponseEmail: string;
  responseEmailVerificationCodeHash: string;
  responseEmailVerificationExpiresAt: Date;
  responseEmailVerificationAttempts: number;
  userName: string;
  social: Social[];
  image: string;
  imageId: string;
  about: string;
  positions: Position[];
  educationRecords: Education[];
  services: Service[];
}

const socialSchema = new Schema<Social>({
  platform: { type: String },
  link: { type: String },
});

const positionSchema = new Schema<Position>({
  title: { type: String },
  company: { type: String },
  location: { type: String },
  isCurrentPosition: { type: Boolean },
  startedAt: { type: Object },
  endedAt: { type: Object },
  description: { type: String },
});

const educationSchema = new Schema<Education>({
  title: { type: String },
  location: { type: String },
  startedAtYear: { type: String },
  endedAtYear: { type: String },
  description: { type: String },
});

const serviceSchema = new Schema<Service>({
  name: { type: String },
  feeType: { type: String },
  fixedCost: { type: Object },
  skills: { type: [String] },
  description: { type: String },
  deliverables: { type: String },
});

const profileSchema = new Schema<IProfile>(
  {
    activeDesign: {
      type: String,
      enum: [...portfolioDesigns],
      default: defaultPortfolioDesign,
    },
    name: {
      type: String,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
    skills: {
      type: Schema.Types.Mixed,
    },
    location: {
      type: String,
      trim: true,
      default: "India",
    },
    responseEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    responseEmailVerified: {
      type: Boolean,
      default: false,
    },
    pendingResponseEmail: {
      type: String,
      trim: true,
      lowercase: true,
    },
    responseEmailVerificationCodeHash: {
      type: String,
      select: false,
    },
    responseEmailVerificationExpiresAt: {
      type: Date,
    },
    responseEmailVerificationAttempts: {
      type: Number,
      default: 0,
    },
    userName: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    social: { type: [socialSchema] },
    image: {
      type: String,
    },
    imageId: {
      type: String,
    },
    about: {
      type: String,
    },
    positions: {
      type: [positionSchema],
    },
    educationRecords: {
      type: [educationSchema],
    },
    services: {
      type: [serviceSchema],
    },
  },
  {
    timestamps: true,
  },
);

const Profile = mongoose.model<IProfile>("Profile", profileSchema);

export default Profile;
