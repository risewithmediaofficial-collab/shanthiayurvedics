import mongoose from 'mongoose';
import { ORDER_STATUS } from '../constants/orderStates.js';

const orderItemSchema = new mongoose.Schema({
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  batchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProductBatch',
    required: false,
    default: null
  },
  productName: {
    type: String,
    required: true
  },
  sku: {
    type: String,
    required: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  unitPrice: {
    type: Number,
    required: true,
    min: 0
  },
  discount: {
    type: Number,
    default: 0,
    min: 0
  },
  discountPercent: {
    type: Number,
    default: 0,
    min: 0
  },
  weight: {
    type: Number,
    default: 0,
    min: 0
  },
  total: {
    type: Number,
    required: true,
    min: 0
  }
});

const orderStatusHistoryItemSchema = new mongoose.Schema({
  fromStatus: String,
  toStatus: String,
  changedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  timestamp: {
    type: Date,
    default: Date.now
  },
  notes: String
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      index: true
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true
    },
    telecallerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    telecallerName: {
      type: String,
      trim: true
    },
    telecallerPhone: {
      type: String,
      trim: true
    },
    items: [orderItemSchema],
    subtotal: {
      type: Number,
      required: true,
      min: 0
    },
    discountTotal: {
      type: Number,
      default: 0,
      min: 0
    },
    shippingCharge: {
      type: Number,
      default: 0,
      min: 0
    },
    codAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    advanceAmount: {
      type: Number,
      default: 0,
      min: 0
    },
    advanceUtr: {
      type: String,
      trim: true,
      default: ''
    },
    weight: {
      type: Number,
      default: 0,
      min: 0
    },
    grandTotal: {
      type: Number,
      required: true,
      min: 0
    },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      default: ORDER_STATUS.NEW,
      index: true
    },
    orderChannel: {
      type: String,
      enum: ['DIRECT', 'COUNTER_SALE', 'ONLINE', 'TELECALLING'],
      default: 'DIRECT'
    },
    isOfficeSale: {
      type: Boolean,
      default: false,
      index: true
    },
    paymentMethod: {
      type: String,
      enum: ['COD', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CASH'],
      default: 'COD'
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'COD_PENDING', 'FAILED', 'REFUNDED'],
      default: 'COD_PENDING',
      index: true
    },
    patientDetails: {
      patientName: { type: String, trim: true },
      fatherName: { type: String, trim: true },
      mobile: { type: String, trim: true },
      alternateMobile: { type: String, trim: true }
    },
    patientAppRegistered: {
      type: Boolean,
      default: false
    },
    offerPrice: {
      type: Number
    },
    deliveryAddress: {
      street: { type: String, default: 'Direct Office Counter' },
      landmark: { type: String },
      village: { type: String },
      taluk: { type: String },
      district: { type: String },
      city: { type: String, default: 'Hosur' },
      state: { type: String, default: 'Tamil Nadu' },
      pincode: { type: String, default: '635109' },
      phone: { type: String },
      alternatePhone: { type: String }
    },
    notes: {
      type: String,
      trim: true
    },
    cancellationReason: {
      type: String,
      trim: true
    },
    trackingNumber: {
      type: String,
      trim: true,
      index: true
    },
    scannedAt: {
      type: Date
    },
    courierName: {
      type: String,
      default: 'India Post'
    },
    isVerified: {
      type: Boolean,
      default: false
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    verifiedAt: {
      type: Date
    },
    assignedVerifierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    whatsappConfirmationSentAt: {
      type: Date
    },
    whatsappConfirmationStatus: {
      type: String,
      enum: ['NOT_SENT', 'SENT', 'FAILED'],
      default: 'NOT_SENT'
    },
    whatsappDispatchSentAt: {
      type: Date
    },
    whatsappDispatchStatus: {
      type: String,
      enum: ['NOT_SENT', 'SENT', 'FAILED'],
      default: 'NOT_SENT'
    },
    statusHistory: [orderStatusHistoryItemSchema]
  },
  {
    timestamps: true
  }
);

orderSchema.index({ branchId: 1, status: 1 });
orderSchema.index({ telecallerId: 1, createdAt: -1 });
orderSchema.index({ branchId: 1, createdAt: -1 });
orderSchema.index({ orderChannel: 1 });
orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ telecallerName: 1 });

// Ensure COD collect amount never equals or exceeds MRP when an advance was paid
orderSchema.pre('save', function (next) {
  if (this.paymentMethod === 'COD' || this.paymentMethod === 'CASH_ON_DELIVERY') {
    const adv = Math.max(0, Number(this.advanceAmount) || 0);
    const grand = Math.max(0, Number(this.grandTotal) || 0);
    const maxCod = Math.max(0, grand - adv);
    if (adv > 0) {
      if (this.codAmount === undefined || this.codAmount === null || this.codAmount > maxCod || this.codAmount >= grand) {
        this.codAmount = maxCod;
      }
    } else {
      if (this.codAmount === undefined || this.codAmount === null || this.codAmount === 0) {
        this.codAmount = grand;
      }
    }
  } else {
    this.codAmount = 0;
  }
  next();
});

export const Order = mongoose.model('Order', orderSchema);
export default Order;
