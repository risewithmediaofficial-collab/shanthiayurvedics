import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  User,
  Phone,
  MapPin,
  Package,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Percent,
  Truck,
  Smartphone,
  MessageSquare,
  Sparkles,
  Search,
  ChevronDown,
  ChevronUp,
  Printer,
  ListChecks
} from 'lucide-react';
import apiClient from '../../api/apiClient.js';
import { Modal } from '../../components/common/Modal.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Input } from '../../components/common/Input.jsx';
import { Select } from '../../components/common/Select.jsx';
import { Badge } from '../../components/common/Badge.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useBranch } from '../../context/BranchContext.jsx';
import { PrintableInvoiceModal } from './PrintableInvoiceModal.jsx';
import { INDIAN_STATES, normalizeIndianState, lookupPondicherryPincode } from '../../utils/indiaGeo.js';

export function OrderCreateModal({
  isOpen,
  onClose,
  initialPatientData = null,
  telecallerId = null,
  isOfficeSale = false,
  onOrderCreated = null
}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId, availableBranches = [], allBranches = [] } = useBranch();

  const activeBranch = useMemo(() => {
    return (
      (availableBranches.length > 0 && availableBranches.find(b => (b._id || b.id)?.toString() === selectedBranchId?.toString())) ||
      (allBranches.length > 0 && allBranches.find(b => (b._id || b.id)?.toString() === selectedBranchId?.toString())) ||
      availableBranches[0] ||
      allBranches[0] ||
      null
    );
  }, [availableBranches, allBranches, selectedBranchId]);

  const currentBranchName = activeBranch?.name || 'Clinic';

  const isOfficeSaleRoute = typeof window !== 'undefined' && window.location.pathname.includes('/orders/counter-sale');
  const isTelecaller = user?.role === 'TELECALLER' || Boolean(telecallerId);
  const [isOfficeOrder, setIsOfficeOrder] = useState(Boolean(!isTelecaller && (isOfficeSale || isOfficeSaleRoute)));
  const [createdOrderForInvoice, setCreatedOrderForInvoice] = useState(null);

  // Sync office order mode and defaults
  useEffect(() => {
    if (isTelecaller) {
      setIsOfficeOrder(false);
    } else if (isOfficeSale || isOfficeSaleRoute) {
      setIsOfficeOrder(true);
      setShippingCharge('0');
      setPaymentMethod('CASH');
    }
  }, [isTelecaller, isOfficeSale, isOfficeSaleRoute, isOpen]);

  // 1. Customer / Patient Details
  const [patientName, setPatientName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [mobile, setMobile] = useState('');
  const [altMobile, setAltMobile] = useState('');

  // 2. Delivery Address
  const [pincode, setPincode] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('Tamil Nadu');
  const [taluk, setTaluk] = useState('');
  const [village, setVillage] = useState('');
  const [street, setStreet] = useState('');
  const [landmark, setLandmark] = useState('');
  const [isManualAddressOpen, setIsManualAddressOpen] = useState(false);
  const [isPincodeLoading, setIsPincodeLoading] = useState(false);
  const [availablePostOffices, setAvailablePostOffices] = useState([]);
  const [isCustomVillage, setIsCustomVillage] = useState(false);

  // 3. Products
  const [products, setProducts] = useState([
    { productId: '', batchId: '', quantity: 1, unitPrice: 0, discountPercent: 0, weight: 0 }
  ]);
  const [offerPrice, setOfferPrice] = useState('');
  const [isChecklistOpen, setIsChecklistOpen] = useState(false);
  const [checklistSearch, setChecklistSearch] = useState('');
  const [checklistSelection, setChecklistSelection] = useState({});
  const [discountPercent, setDiscountPercent] = useState(0);

  // 4. Logistics & Payment (Supports India Post, TPC, and Manual Entry e.g. ST Courier)
  const [courierType, setCourierType] = useState('India Post'); // 'India Post' | 'The Professional Courier' | 'MANUAL'
  const [customCourierName, setCustomCourierName] = useState('ST Courier');
  const [manualTrackingNumber, setManualTrackingNumber] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('COD'); // 'COD' | 'ONLINE'
  const [shippingCharge, setShippingCharge] = useState('0');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceUtr, setAdvanceUtr] = useState('');
  const [codAmount, setCodAmount] = useState('');

  const isTPC = courierType === 'The Professional Courier';
  const resolvedCourierName = isOfficeOrder
    ? 'Direct Office Counter'
    : (courierType === 'MANUAL'
        ? (customCourierName.trim() || 'ST Courier')
        : courierType);

  const handleCourierChange = (newCourier) => {
    setCourierType(newCourier);
    if (newCourier === 'The Professional Courier') {
      setPaymentMethod('ONLINE');
      setCodAmount('');
    }
  };

  useEffect(() => {
    if (isTPC && paymentMethod === 'COD') {
      setPaymentMethod('ONLINE');
      setCodAmount('');
    }
  }, [isTPC, paymentMethod]);

  // 5. Patient App Registration
  const [registerPatientApp, setRegisterPatientApp] = useState(true);

  // 6. Notes
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  // 7. Telecaller / Attribution Details
  const [selectedTelecallerId, setSelectedTelecallerId] = useState(
    telecallerId || (user?.role === 'TELECALLER' ? String(user._id || user.id || '') : '')
  );
  const [selectedTelecallerName, setSelectedTelecallerName] = useState(
    user?.role === 'TELECALLER' ? (user.name || '') : ''
  );
  const [selectedTelecallerPhone, setSelectedTelecallerPhone] = useState(
    user?.role === 'TELECALLER' ? (user.phone || user.mobile || '') : ''
  );

  // Fetch active telecallers & staff for attribution
  const { data: telecallersList = [] } = useQuery({
    queryKey: ['active-telecallers-order-create'],
    queryFn: async () => {
      try {
        const res = await apiClient.get('/users', { params: { limit: 100 } });
        const list = res.data?.data || (Array.isArray(res.data) ? res.data : []);
        return list.filter((u) => u.isActive !== false);
      } catch (e) {
        console.error('Failed to load telecallers list:', e);
        return [];
      }
    },
    enabled: Boolean(isOpen && user)
  });

  const telecallerSelectOptions = useMemo(() => {
    const list = telecallersList
      .filter((u) => u.role === 'TELECALLER' || u.role === 'MANAGER' || u.role === 'DISTRIBUTOR')
      .map((tc) => ({
        value: String(tc._id || tc.id),
        label: `${tc.name}${tc.role === 'MANAGER' ? ' (Manager)' : tc.role === 'DISTRIBUTOR' ? ' (Distributor)' : ''}${tc.phone ? ` • ${tc.phone}` : ''}`
      }));

    if (user && !list.some((opt) => opt.value === String(user._id || user.id))) {
      list.unshift({
        value: String(user._id || user.id),
        label: `${user.name} (${user.role || 'Staff'})${user.phone ? ` • ${user.phone}` : ''}`
      });
    }

    return [
      { value: '', label: 'Select Telecaller...' },
      ...list
    ];
  }, [telecallersList, user]);

  const handleTelecallerChange = (tcId) => {
    setSelectedTelecallerId(tcId);
    if (!tcId) {
      setSelectedTelecallerName('');
      setSelectedTelecallerPhone('');
      return;
    }
    const found = telecallersList.find((tc) => String(tc._id || tc.id) === String(tcId)) ||
      (user && String(user._id || user.id) === String(tcId) ? user : null);
    if (found) {
      setSelectedTelecallerName(found.name || '');
      setSelectedTelecallerPhone(found.phone || found.mobile || '');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      if (user?.role !== 'TELECALLER' && !telecallerId) {
        setSelectedTelecallerId('');
        setSelectedTelecallerName('');
        setSelectedTelecallerPhone('');
      }
      return;
    }
    if (telecallerId) {
      setSelectedTelecallerId(String(telecallerId));
    } else if (user?.role === 'TELECALLER') {
      setSelectedTelecallerId(String(user._id || user.id || ''));
      setSelectedTelecallerName(user.name || '');
      setSelectedTelecallerPhone(user.phone || user.mobile || '');
    }
  }, [isOpen, telecallerId, user]);

  useEffect(() => {
    if (selectedTelecallerId && telecallersList.length > 0 && !selectedTelecallerPhone) {
      const found = telecallersList.find((tc) => String(tc._id || tc.id) === String(selectedTelecallerId));
      if (found) {
        if (!selectedTelecallerName) setSelectedTelecallerName(found.name || '');
        setSelectedTelecallerPhone(found.phone || found.mobile || '');
      }
    }
  }, [selectedTelecallerId, telecallersList]);

  // Fetch product catalog
  const { data: productsData } = useQuery({
    queryKey: ['productsForOrder'],
    queryFn: async () => {
      const res = await apiClient.get('/products', { params: { limit: 100 } });
      const _rd = res.data?.data; return Array.isArray(_rd) ? _rd : [];
    },
    enabled: isOpen
  });

  // Pre-fill initial data if provided (e.g. from Lead or Repeat Customer Order)
  useEffect(() => {
    if (initialPatientData) {
      if (initialPatientData.name || initialPatientData.patientName) setPatientName(initialPatientData.name || initialPatientData.patientName);
      if (initialPatientData.mobile) setMobile(initialPatientData.mobile);
      if (initialPatientData.fatherName) setFatherName(initialPatientData.fatherName);
      if (initialPatientData.altMobile || initialPatientData.alternateMobile) setAltMobile(initialPatientData.altMobile || initialPatientData.alternateMobile);
      if (initialPatientData.city) setDistrict(initialPatientData.city);
      if (initialPatientData.state) setState(initialPatientData.state);
      if (initialPatientData.pincode) setPincode(initialPatientData.pincode);
      if (initialPatientData.street) setStreet(initialPatientData.street);
      if (initialPatientData.landmark) setLandmark(initialPatientData.landmark);
      if (initialPatientData.village) setVillage(initialPatientData.village);
      if (Array.isArray(initialPatientData.items) && initialPatientData.items.length > 0) {
        setProducts(initialPatientData.items);
      }
      if (initialPatientData.telecallerId || initialPatientData.assignedTelecallerId) {
        setSelectedTelecallerId(String(initialPatientData.telecallerId || initialPatientData.assignedTelecallerId));
      }
      if (initialPatientData.telecallerName) setSelectedTelecallerName(initialPatientData.telecallerName);
      if (initialPatientData.telecallerPhone) setSelectedTelecallerPhone(initialPatientData.telecallerPhone);
    }
  }, [initialPatientData, isOpen]);

  // Real-time Pincode Lookup via India Postal API (with Pondicherry local fallback)
  useEffect(() => {
    const cleanPin = pincode.trim();
    if (cleanPin.length === 6 && /^\d{6}$/.test(cleanPin)) {
      const localPy = lookupPondicherryPincode(cleanPin);
      if (localPy) {
        setDistrict(localPy.district);
        setState(localPy.state);
        setTaluk(localPy.taluk);
        setAvailablePostOffices([localPy.city]);
        setIsCustomVillage(false);
        setVillage((prev) => prev || localPy.city);
      }

      setIsPincodeLoading(true);
      fetch(`https://api.postalpincode.in/pincode/${cleanPin}`)
        .then((res) => res.json())
        .then((data) => {
          setIsPincodeLoading(false);
          if (data?.[0]?.Status === 'Success' && data[0].PostOffice?.length > 0) {
            const poList = data[0].PostOffice;
            const names = poList.map((p) => p.Name).filter(Boolean);
            const first = poList[0];
            setDistrict(first.District || localPy?.district || '');
            setState(normalizeIndianState(first.State || localPy?.state || 'Tamil Nadu'));
            setTaluk(first.Taluk || first.Block || localPy?.taluk || '');
            setAvailablePostOffices(names);
            setIsCustomVillage(false);
            setVillage((prev) => (names.includes(prev) ? prev : names[0] || ''));
          } else if (!localPy) {
            setAvailablePostOffices([]);
          }
        })
        .catch(() => {
          setIsPincodeLoading(false);
          if (!localPy) setAvailablePostOffices([]);
        });
    } else {
      setAvailablePostOffices([]);
    }
  }, [pincode]);

  // Product Selection Handlers
  const handleProductChange = (index, prodId) => {
    const prod = productsData?.find((p) => p._id === prodId);
    const updated = [...products];
    updated[index] = {
      ...updated[index],
      productId: prodId,
      batchId: prod?.batches?.[0]?._id || '',
      unitPrice: prod?.price || 0,
      discountPercent: updated[index]?.discountPercent || 0,
      weight: Number(prod?.weight) || 0
    };
    setProducts(updated);
  };

  const handleBatchChange = (index, batchId) => {
    const updated = [...products];
    updated[index].batchId = batchId;
    setProducts(updated);
  };

  const handleQuantityChange = (index, qty) => {
    const updated = [...products];
    if (qty === '' || qty === null || qty === undefined) {
      updated[index].quantity = '';
    } else {
      const parsed = parseInt(qty, 10);
      updated[index].quantity = isNaN(parsed) ? '' : Math.max(1, parsed);
    }
    setProducts(updated);
  };

  const handleQuantityBlur = (index) => {
    const updated = [...products];
    if (!updated[index].quantity || Number(updated[index].quantity) < 1) {
      updated[index].quantity = 1;
      setProducts(updated);
    }
  };

  const handleDiscountPercentChange = (index, pct) => {
    const updated = [...products];
    if (pct === '' || pct === null || pct === undefined) {
      updated[index] = {
        ...updated[index],
        discountPercent: ''
      };
    } else {
      const cleanPct = Math.min(100, Math.max(0, Number(pct) || 0));
      updated[index] = {
        ...updated[index],
        discountPercent: cleanPct
      };
    }
    setProducts(updated);
  };

  const addProductRow = () => {
    setProducts([...products, { productId: '', batchId: '', quantity: 1, unitPrice: 0, discountPercent: 0, weight: 0 }]);
  };

  const removeProductRow = (index) => {
    if (products.length > 1) {
      setProducts(products.filter((_, i) => i !== index));
    } else {
      setProducts([{ productId: '', batchId: '', quantity: 1, unitPrice: 0, discountPercent: 0, weight: 0 }]);
    }
  };

  const toggleChecklistProduct = (prodId) => {
    setChecklistSelection((prev) => {
      const next = { ...prev };
      if (next[prodId]) {
        delete next[prodId];
      } else {
        next[prodId] = 1;
      }
      return next;
    });
  };

  const setChecklistProductQty = (prodId, rawQty) => {
    const parsed = parseInt(rawQty, 10);
    const qty = Number.isNaN(parsed) ? 1 : Math.max(1, parsed);
    setChecklistSelection((prev) => ({
      ...prev,
      [prodId]: qty
    }));
  };

  const addChecklistProducts = () => {
    const selectedIds = Object.keys(checklistSelection);
    if (selectedIds.length === 0) return;

    const existingValid = products.filter((item) => Boolean(item.productId));
    const nextProducts = [...existingValid];

    selectedIds.forEach((prodId) => {
      const prod = productsData?.find((p) => p._id === prodId);
      if (!prod) return;
      const qtyToAdd = Math.max(1, Number(checklistSelection[prodId]) || 1);
      const existingIdx = nextProducts.findIndex((item) => item.productId === prodId);
      if (existingIdx >= 0) {
        nextProducts[existingIdx] = {
          ...nextProducts[existingIdx],
          quantity: (Number(nextProducts[existingIdx].quantity) || 1) + qtyToAdd
        };
      } else {
        nextProducts.push({
          productId: prod._id,
          batchId: prod?.batches?.[0]?._id || '',
          quantity: qtyToAdd,
          unitPrice: prod?.price || 0,
          discountPercent: 0,
          weight: Number(prod?.weight) || 0
        });
      }
    });

    setProducts(nextProducts.length > 0 ? nextProducts : [{ productId: '', batchId: '', quantity: 1, unitPrice: 0, discountPercent: 0, weight: 0 }]);
    setChecklistSelection({});
    setChecklistSearch('');
    setIsChecklistOpen(false);
  };

  // Calculations: Subtotal, Total Weight, Item Discounts, Shipping, and COD
  const productsGrossSubtotal = products.reduce((acc, item) => {
    return acc + (Number(item.unitPrice) || 0) * (Number(item.quantity) || 1);
  }, 0);

  const itemsDiscountTotal = products.reduce((acc, item) => {
    const unitPrice = Number(item.unitPrice) || 0;
    const pct = Number(item.discountPercent) || 0;
    const discountPerUnit = Math.round((unitPrice * pct) / 100);
    return acc + (discountPerUnit * (Number(item.quantity) || 1));
  }, 0);

  const productsNetSubtotal = Math.max(0, productsGrossSubtotal - itemsDiscountTotal);

  const totalWeightGrams = products.reduce((acc, item) => {
    const prod = productsData?.find((p) => p._id === item.productId);
    const w = Number(item.weight ?? prod?.weight ?? 0);
    return acc + (w * (Number(item.quantity) || 1));
  }, 0);

  const formattedTotalWeight = totalWeightGrams >= 1000
    ? `${(totalWeightGrams / 1000).toFixed(2)} kg (${totalWeightGrams} g)`
    : `${totalWeightGrams} g`;

  // Additional order-level discount (from 10% / 20% overall buttons)
  const orderLevelDiscountAmount = discountPercent > 0 ? Math.round((productsNetSubtotal * discountPercent) / 100) : 0;
  const totalDiscountAmount = itemsDiscountTotal + orderLevelDiscountAmount;
  const parsedShippingCharge = isOfficeOrder ? 0 : (Number(shippingCharge) || 0);
  const autoCalculatedTotal = Math.max(0, productsGrossSubtotal - totalDiscountAmount + parsedShippingCharge);
  const finalPayableTotal = offerPrice.trim() !== '' ? Number(offerPrice) : autoCalculatedTotal;
  const parsedAdvance = Math.max(0, Number(advanceAmount) || 0);
  const defaultCodToCollect = Math.max(0, finalPayableTotal - parsedAdvance);
  const effectiveCodAmount = isOfficeOrder || isTPC
    ? 0
    : (paymentMethod === 'COD'
        ? (codAmount.trim() !== '' ? Number(codAmount) : defaultCodToCollect)
        : 0);

  // Order Submission Mutation
  const createOrderMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post('/orders', payload);
      return res.data?.data;
    },
    onSuccess: (newOrder) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['counterOrders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });

      if (onOrderCreated) {
        onOrderCreated(newOrder);
        onClose();
      } else if (isOfficeOrder) {
        setCreatedOrderForInvoice(newOrder);
      } else {
        onClose();
      }
    },
    onError: (err) => {
      setFormError(err.response?.data?.message || 'Failed to place order. Check inventory stock.');
    }
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    setFormError('');

    const validItems = products.filter((p) => p.productId);
    if (validItems.length === 0) {
      setFormError('Please select at least one valid product.');
      return;
    }

    if (!isOfficeOrder && courierType === 'MANUAL' && !customCourierName.trim()) {
      setFormError('Please enter a courier service name (e.g. ST Courier).');
      return;
    }

    if (!isOfficeOrder && isTPC && paymentMethod === 'COD') {
      setFormError('The Professional Courier does not support Cash on Delivery (COD). Pre-payment (UPI/Online) is required.');
      return;
    }

    const matchedTc = telecallersList.find((tc) => String(tc._id || tc.id) === String(selectedTelecallerId)) ||
      (user && String(user._id || user.id) === String(selectedTelecallerId) ? user : null);
    const finalTelecallerId = selectedTelecallerId || telecallerId || (user?.role === 'TELECALLER' ? (user._id || user.id) : undefined);
    const finalTelecallerName = selectedTelecallerName || matchedTc?.name || (user?.role === 'TELECALLER' ? user?.name : undefined);
    const finalTelecallerPhone = selectedTelecallerPhone || matchedTc?.phone || (user?.role === 'TELECALLER' ? (user?.phone || user?.mobile) : undefined);

    createOrderMutation.mutate({
      patientName,
      fatherName,
      mobile,
      altMobile,
      courierName: resolvedCourierName,
      trackingNumber: manualTrackingNumber.trim() || undefined,
      telecallerId: finalTelecallerId,
      telecallerName: finalTelecallerName,
      telecallerPhone: finalTelecallerPhone,
      items: validItems.map((p) => {
        const prod = productsData?.find((pr) => pr._id === p.productId);
        const uPrice = Number(p.unitPrice);
        const dPct = Number(p.discountPercent || 0);
        const dAmount = Math.round((uPrice * dPct) / 100);
        return {
          productId: p.productId,
          batchId: p.batchId || undefined,
          quantity: Math.max(1, Number(p.quantity) || 1),
          unitPrice: uPrice,
          discountPercent: dPct,
          discount: dAmount,
          weight: Number(p.weight ?? prod?.weight ?? 0)
        };
      }),
      weight: totalWeightGrams,
      shippingCharge: isOfficeOrder ? 0 : parsedShippingCharge,
      advanceAmount: parsedAdvance,
      advanceUtr: advanceUtr.trim(),
      codAmount: isOfficeOrder || isTPC ? 0 : effectiveCodAmount,
      discountTotal: totalDiscountAmount,
      offerPrice: offerPrice.trim() !== '' ? Number(offerPrice) : undefined,
      paymentMethod: isOfficeOrder ? paymentMethod : (isTPC ? 'ONLINE' : paymentMethod),
      orderChannel: isOfficeOrder ? 'COUNTER_SALE' : 'DIRECT',
      isOfficeSale: isOfficeOrder,
      status: isOfficeOrder ? 'DELIVERED' : undefined,
      patientAppRegistered: registerPatientApp,
      deliveryAddress: {
        street: isOfficeOrder ? 'Direct Walk-In Office Counter' : (street || 'Main Clinic Road'),
        landmark: isOfficeOrder ? undefined : landmark,
        village: isOfficeOrder ? undefined : village,
        taluk: isOfficeOrder ? undefined : taluk,
        district: district || 'Hosur',
        city: district || 'Hosur',
        state: isOfficeOrder ? 'Tamil Nadu' : state,
        pincode: isOfficeOrder ? '635109' : (pincode || '635109'),
        phone: mobile,
        alternatePhone: altMobile
      },
      notes: notes || (isOfficeOrder ? 'Direct Office Counter Sale' : undefined)
    });
  };

  const footerActions = (
    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between w-full gap-2.5">
      <Button variant="secondary" type="button" onClick={onClose} className="w-full sm:w-auto">
        Cancel
      </Button>
      <div className="flex items-center gap-2 w-full sm:w-auto">
        {isOfficeOrder ? (
          <Button
            variant="primary"
            type="submit"
            form="order-create-form"
            icon={Printer}
            isLoading={createOrderMutation.isPending}
            className="w-full sm:w-auto px-5 bg-purple-700 hover:bg-purple-800 text-white font-bold shadow-sm text-xs tracking-wide cursor-pointer"
          >
            Save & Print Counter Bill
          </Button>
        ) : (
          <Button
            variant="primary"
            type="submit"
            form="order-create-form"
            icon={CheckCircle2}
            isLoading={createOrderMutation.isPending}
            className="w-full sm:w-auto px-5 bg-gradient-to-r from-emerald-700 to-ayur-800 hover:from-emerald-600 hover:to-ayur-700 text-white font-bold shadow-sm text-xs tracking-wide cursor-pointer"
          >
            Save & Place Order
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isOfficeOrder ? "Office Sale / Counter Bill" : "Create Prescription Order"}
      subtitle={isOfficeOrder ? "Direct walk-in counter billing with instant stock reservation (₹0 shipping)" : "Atomically reserves herbal stock and automatically sends MSG91 WhatsApp order confirmation"}
      maxWidth="max-w-3xl"
      icon="/shanthi_logo.png"
      footer={footerActions}
    >
      <form id="order-create-form" onSubmit={handleSubmit} className="space-y-6 text-slate-800">
        {formError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Order Mode Switcher (Hidden for Telecallers - Telecaller orders are strictly Courier Delivery) */}
        {!isTelecaller && (
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">Order Mode:</span>
              <button
                type="button"
                onClick={() => {
                  setIsOfficeOrder(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  !isOfficeOrder
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                📦 Courier Delivery
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOfficeOrder(true);
                  setShippingCharge('0');
                  setCodAmount('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  isOfficeOrder
                    ? 'bg-purple-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                🏪 Office / Counter Sale
              </button>
            </div>
            {isOfficeOrder && (
              <span className="px-2.5 py-1 rounded-full bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold">
                Walk-in Patient • Direct Counter Sale
              </span>
            )}
          </div>
        )}

        {/* SECTION 1: 👤 Customer Details */}
        <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-900">
            <User className="w-4 h-4 text-ayur-600" />
            <span>Customer Details</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Patient Name *"
              required
              placeholder="Full name"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
            />
            <Input
              label="Father's Name"
              placeholder="Father's name"
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Mobile *"
              required
              placeholder="10 digit mobile"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              maxLength={10}
            />
            <Input
              label="Alternative Number (Optional)"
              placeholder="10 digit alternate mobile"
              value={altMobile}
              onChange={(e) => setAltMobile(e.target.value)}
              maxLength={10}
            />
          </div>
        </div>

        {/* SECTION 2: Delivery Address for Courier OR Simplified Walk-In Counter Info */}
        {isOfficeOrder ? (
          <div className="p-4 bg-purple-50/70 rounded-2xl border border-purple-200 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-950">
                <span className="text-base">🏪</span>
                <span>Counter Walk-In Sale (No Courier Shipping Required)</span>
              </div>
              <span className="text-[11px] font-bold text-purple-800 bg-purple-100/90 px-2.5 py-0.5 rounded-full border border-purple-200">
                {currentBranchName} Desk • Direct Patient Handover (₹0 Delivery)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Payment Mode *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'CASH', label: '💵 Cash' },
                    { id: 'ONLINE', label: '📱 UPI / QR' },
                    { id: 'CARD', label: '💳 Card POS' }
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setPaymentMethod(mode.id)}
                      className={`py-2 px-1 text-center rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        paymentMethod === mode.id
                          ? 'border-purple-600 bg-purple-700 text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-purple-300'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Input
                  label="Patient City / Area (Optional)"
                  placeholder="e.g. Hosur / Bagalur / Bangalore"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Pincode, courier partner, and postal address are not needed for counter walk-ins.
                </p>
              </div>
            </div>

            {/* Telecaller & Contact Number Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-purple-200/80">
              <div>
                <Select
                  label="Telecaller / Booked By"
                  placeholder="Select Telecaller..."
                  value={selectedTelecallerId}
                  onChange={(e) => handleTelecallerChange(e.target.value)}
                  options={telecallerSelectOptions}
                />
              </div>
              <div>
                <Input
                  label="Contact Number"
                  placeholder="10 digit contact number"
                  value={selectedTelecallerPhone}
                  onChange={(e) => setSelectedTelecallerPhone(e.target.value)}
                  maxLength={15}
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Telecaller contact number for referral tracking & direct patient service.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-900">
                <MapPin className="w-4 h-4 text-ayur-600" />
                <span>Delivery Address</span>
              </div>
              {isPincodeLoading && (
                <span className="text-[11px] text-ayur-700 font-semibold animate-pulse">
                  Fetching postal data...
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <Select
                  label="State"
                  placeholder="Auto filled"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  options={INDIAN_STATES}
                />
              </div>

              <div>
                <Input
                  label="Pincode *"
                  required
                  placeholder="6-digit pincode"
                  value={pincode}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                    setPincode(val);
                  }}
                  maxLength={6}
                />
              </div>

              <div>
                {availablePostOffices.length > 0 && !isCustomVillage ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700 tracking-wide">
                        Post Office *
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsCustomVillage(true)}
                        className="text-[10px] text-ayur-700 hover:underline font-semibold cursor-pointer"
                      >
                        ✏ Type custom
                      </button>
                    </div>
                    <Select
                      placeholder="Select Post Office..."
                      value={village}
                      onChange={(e) => {
                        if (e.target.value === '__CUSTOM__') {
                          setIsCustomVillage(true);
                          setVillage('');
                        } else {
                          setVillage(e.target.value);
                        }
                      }}
                      options={[
                        { value: '', label: 'Select Post Office...' },
                        ...availablePostOffices.map((po) => ({ value: po, label: po })),
                        { value: '__CUSTOM__', label: '✏ Other / Type manually...' }
                      ]}
                    />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-700 tracking-wide">
                        Post Office / Village
                      </label>
                      {availablePostOffices.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIsCustomVillage(false)}
                          className="text-[10px] text-ayur-700 hover:underline font-semibold cursor-pointer"
                        >
                          Choose from list
                        </button>
                      )}
                    </div>
                    <Input
                      placeholder={isPincodeLoading ? 'Fetching post offices...' : 'Village or post office name'}
                      value={village}
                      onChange={(e) => setVillage(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div>
                <Input
                  label="District"
                  placeholder="Auto filled"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                />
              </div>
            </div>

            <div>
              <Input
                label="House No / Street *"
                required
                placeholder="e.g. No 12, Main Road"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Village, Taluk, District and State will be added automatically
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Landmark"
                placeholder="Near school / temple / hospital"
                value={landmark}
                onChange={(e) => setLandmark(e.target.value)}
              />
              <Input
                label="Taluk (Optional)"
                placeholder="Taluk / Block name"
                value={taluk}
                onChange={(e) => setTaluk(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* SECTION 3: 📦 Products & Weight */}
        <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-900">
              <Package className="w-4 h-4 text-ayur-600" />
              <span>Products</span>
              {totalWeightGrams > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold font-mono">
                  ⚖️ Total Weight: {formattedTotalWeight}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsChecklistOpen((prev) => !prev)}
                className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>{isChecklistOpen ? 'Close Checklist' : 'Select Checklist'}</span>
              </button>
              <button
                type="button"
                onClick={addProductRow}
                className="text-xs text-ayur-700 hover:text-ayur-800 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>
            </div>
          </div>

          {isChecklistOpen && (
            <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={checklistSearch}
                    onChange={(e) => setChecklistSearch(e.target.value)}
                    placeholder="Search products to check & add..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  {Object.keys(checklistSelection).length > 0 && (
                    <button
                      type="button"
                      onClick={() => setChecklistSelection({})}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={addChecklistProducts}
                    disabled={Object.keys(checklistSelection).length === 0}
                  >
                    Add Selected ({Object.keys(checklistSelection).length})
                  </Button>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 bg-white rounded-lg border border-slate-200">
                {(productsData || [])
                  .filter((p) => {
                    const q = checklistSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.name?.toLowerCase().includes(q) ||
                      p.sku?.toLowerCase().includes(q) ||
                      p.category?.toLowerCase().includes(q)
                    );
                  })
                  .map((p) => {
                    const isChecked = Boolean(checklistSelection[p._id]);
                    const alreadyInOrder = products.some((item) => item.productId === p._id);
                    return (
                      <div
                        key={p._id}
                        className={`px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                          isChecked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleChecklistProduct(p._id)}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              <span className="truncate">{p.name}</span>
                              {alreadyInOrder && (
                                <span className="px-1.5 py-0.5 text-[10px] rounded bg-slate-100 text-slate-600 font-medium shrink-0">
                                  In Order
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              ₹{p.price}{p.weight ? ` • ${p.weight}g` : ''}
                            </div>
                          </div>
                        </label>
                        {isChecked && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] font-semibold text-slate-500">Qty</span>
                            <input
                              type="number"
                              min="1"
                              value={checklistSelection[p._id]}
                              onChange={(e) => setChecklistProductQty(p._id, e.target.value)}
                              onFocus={(e) => e.target.select()}
                              className="w-14 px-1.5 py-1 text-xs rounded border border-emerald-300 bg-white text-center font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {products.map((item, idx) => {
              const currentProd = productsData?.find((p) => p._id === item.productId);
              const itemWeight = Number(item.weight ?? currentProd?.weight ?? 0);
              const qty = Number(item.quantity) || 1;
              const lineWeight = itemWeight * qty;
              const unitPrice = Number(item.unitPrice) || 0;
              const pct = Number(item.discountPercent) || 0;
              const discountPerUnit = Math.round((unitPrice * pct) / 100);
              const netUnitPrice = Math.max(0, unitPrice - discountPerUnit);
              const grossLineTotal = unitPrice * qty;
              const netLineTotal = netUnitPrice * qty;
              const discountLineTotal = discountPerUnit * qty;

              return (
                <div
                  key={idx}
                  className="p-3.5 sm:p-4 bg-white rounded-xl border border-slate-200 shadow-xs space-y-3 transition-all hover:border-slate-300"
                >
                  {/* Row Header on Mobile (shows Product number & Trash) */}
                  <div className="flex items-center justify-between sm:hidden pb-1 border-b border-slate-100">
                    <span className="text-xs font-bold text-slate-800">
                      Product #{idx + 1} {idx === 0 && <span className="text-rose-500">*</span>}
                    </span>
                    {(products.length > 1 || Boolean(item.productId)) && (
                      <button
                        type="button"
                        onClick={() => removeProductRow(idx)}
                        className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title={products.length > 1 ? "Remove product row" : "Clear selected product"}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                    {/* Product Selection */}
                    <div className="sm:col-span-5">
                      <div className="hidden sm:block">
                        <label className="block text-xs font-semibold text-slate-700 tracking-wide mb-1.5">
                          Product {idx + 1} {idx === 0 && <span className="text-rose-500">*</span>}
                        </label>
                      </div>
                      <Select
                        placeholder={`Select Product ${idx + 1}...`}
                        value={item.productId}
                        onChange={(e) => handleProductChange(idx, e.target.value)}
                        options={[
                          { value: '', label: `Select Product ${idx + 1}...` },
                          ...(productsData || []).map((p) => ({
                            value: p._id,
                            label: `${p.name} (₹${p.price}${p.weight ? ` • ${p.weight}g` : ''})`
                          }))
                        ]}
                        required={idx === 0}
                      />
                      {currentProd && (
                        <div className="text-[10px] text-slate-500 font-medium mt-1.5 flex items-center gap-1.5 pl-0.5 flex-wrap">
                          <span className="font-mono">Base Rate: ₹{unitPrice}</span>
                          <span>•</span>
                          <span className="font-mono">⚖️ {itemWeight}g</span>
                          {lineWeight > 0 && (
                            <>
                              <span>•</span>
                              <span className="font-semibold text-slate-700 font-mono">Row: {lineWeight}g</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Qty, Discount %, and Row Pricing */}
                    <div className="sm:col-span-7 flex items-end justify-between gap-2.5 flex-wrap sm:flex-nowrap">
                      {/* Qty */}
                      <div className="w-[84px] shrink-0">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Qty
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => handleQuantityChange(idx, e.target.value)}
                          onBlur={() => handleQuantityBlur(idx)}
                          onFocus={(e) => e.target.select()}
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono font-bold text-slate-900 text-center"
                        />
                      </div>

                      {/* Discount % */}
                      <div className="w-[96px] shrink-0">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Disc %
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            placeholder="0"
                            value={item.discountPercent || ''}
                            onChange={(e) => handleDiscountPercentChange(idx, e.target.value)}
                            onFocus={(e) => e.target.select()}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono font-bold text-slate-900 pr-6"
                          />
                          <span className="absolute right-2 top-2 text-xs text-slate-400 font-bold pointer-events-none">%</span>
                        </div>
                      </div>

                      {/* Subtotal & Desktop Delete */}
                      <div className="flex-1 flex items-center justify-end gap-2 min-w-[90px]">
                        <div className="text-right">
                          {pct > 0 && (
                            <div className="text-[10px] text-slate-400 line-through font-mono">
                              ₹{grossLineTotal.toLocaleString()}
                            </div>
                          )}
                          <div className={`font-black font-mono text-base ${pct > 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                            ₹{netLineTotal.toLocaleString()}
                          </div>
                          {pct > 0 && (
                            <div className="text-[9px] text-emerald-600 font-semibold font-mono whitespace-nowrap">
                              Saved ₹{discountLineTotal}
                            </div>
                          )}
                        </div>
                        {(products.length > 1 || Boolean(item.productId)) && (
                          <button
                            type="button"
                            onClick={() => removeProductRow(idx)}
                            className="hidden sm:inline-flex p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors ml-1 cursor-pointer shrink-0"
                            title={products.length > 1 ? "Remove product row" : "Clear selected product"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quick Discount % Pill Buttons & Per-Product Breakdown */}
                  {Boolean(item.productId) && (
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 flex-wrap gap-2 text-[11px]">
                      <div className="flex items-center gap-1 overflow-x-auto scrollbar-none whitespace-nowrap py-0.5">
                        <span className="text-[10px] text-slate-500 font-semibold mr-0.5 shrink-0">Quick Disc:</span>
                        {[0, 5, 10, 15, 20].map((presetPct) => (
                          <button
                            key={presetPct}
                            type="button"
                            onClick={() => handleDiscountPercentChange(idx, presetPct)}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer shrink-0 ${
                              pct === presetPct
                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {presetPct === 0 ? '0%' : `${presetPct}%`}
                          </button>
                        ))}
                      </div>

                      {pct > 0 && (
                        <div className="text-[11px] font-medium text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1.5">
                          <span>🏷️ {pct}% Off:</span>
                          <span className="font-mono font-bold">-₹{discountLineTotal}</span>
                          <span className="text-slate-500">(@ ₹{netUnitPrice}/unit)</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Offer Price & Discounts */}
          <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="w-full sm:max-w-xs">
              <Input
                label="Offer Price ₹ (optional) — total for the whole order"
                placeholder="Leave blank for auto"
                type="number"
                value={offerPrice}
                onChange={(e) => {
                  setOfferPrice(e.target.value);
                  setDiscountPercent(0);
                }}
              />
            </div>

            <div className="flex items-center gap-2 pt-4 sm:pt-0">
              <button
                type="button"
                onClick={() => {
                  setDiscountPercent(10);
                  setOfferPrice('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  discountPercent === 10
                    ? 'bg-ayur-800 text-white border-ayur-800'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                🏷️ 10% Off
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscountPercent(20);
                  setOfferPrice('');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                  discountPercent === 20
                    ? 'bg-ayur-800 text-white border-ayur-800'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                🏷️ 20% Off
              </button>
              {discountPercent > 0 && (
                <button
                  type="button"
                  onClick={() => setDiscountPercent(0)}
                  className="px-2 py-1 text-xs text-rose-600 hover:text-rose-700 font-bold"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>

        {/* SECTION 4: 🚚 Courier Partner & Payment Method (Only for Courier Delivery) */}
        {!isOfficeOrder && (
          <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200 space-y-4">
            {/* 4A. Courier Partner Selection */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  1. Select Courier Service Partner *
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  {isTPC ? '⚡ Professional Express' : (courierType === 'MANUAL' ? `🚚 ${resolvedCourierName}` : '📮 India Post Speed Post')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* India Post Option */}
                <button
                  type="button"
                  onClick={() => handleCourierChange('India Post')}
                  className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer relative ${
                    courierType === 'India Post'
                      ? 'border-ayur-700 bg-ayur-50/70 shadow-sm ring-2 ring-ayur-600/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="text-2xl mb-1">📮</div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      COD + UPI
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 text-sm flex items-center justify-between">
                    <span>India Post</span>
                    {(state?.toLowerCase().includes('karnataka') || /^(56|57|58|59)/.test((pincode || '').trim())) && (
                      <span className="text-[9px] bg-amber-100 text-amber-900 font-extrabold px-1.5 py-0.5 rounded border border-amber-300">
                        KA: 1000054429
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    {(state?.toLowerCase().includes('karnataka') || /^(56|57|58|59)/.test((pincode || '').trim()))
                      ? 'Speed Post · Karnataka Hub (Biller ID 1000054429 • PIN 562106)'
                      : 'Speed Post · Supports Doorstep COD & Prepaid'}
                  </div>
                </button>

                {/* The Professional Courier Option */}
                <button
                  type="button"
                  onClick={() => handleCourierChange('The Professional Courier')}
                  className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer relative ${
                    isTPC
                      ? 'border-blue-600 bg-blue-50/70 shadow-sm ring-2 ring-blue-500/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="text-2xl mb-1">⚡</div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      Prepaid Only
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 text-sm">Professional (TPC)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    Express courier network · Strictly Pre-Payment
                  </div>
                </button>

                {/* Manual / Other Courier Option (ST Courier, DTDC, etc.) */}
                <button
                  type="button"
                  onClick={() => handleCourierChange('MANUAL')}
                  className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer relative ${
                    courierType === 'MANUAL'
                      ? 'border-emerald-600 bg-emerald-50/70 shadow-sm ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="text-2xl mb-1">🚚</div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      COD + UPI
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 text-sm">Other Courier (Manual)</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    ST Courier, DTDC, Trackon or Local Branch Courier
                  </div>
                </button>
              </div>

              {/* Custom / Manual Courier Details Input Box */}
              {courierType === 'MANUAL' && (
                <div className="mt-3 p-3.5 bg-white rounded-xl border border-emerald-300 shadow-sm space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <span>🚚 Enter Courier Partner & Booking Details</span>
                    </span>
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                      Manual Courier Entry
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Courier Partner Name *
                      </label>
                      <Input
                        type="text"
                        placeholder="e.g. ST Courier"
                        value={customCourierName}
                        onChange={(e) => setCustomCourierName(e.target.value)}
                        required
                      />
                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <span className="text-[10px] text-slate-400 font-medium">Quick Pick:</span>
                        {['ST Courier', 'DTDC', 'Trackon', 'Professional (Local)', 'French Courier', 'Anjani Courier'].map((cName) => (
                          <button
                            key={cName}
                            type="button"
                            onClick={() => setCustomCourierName(cName)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                              customCourierName.trim().toLowerCase() === cName.toLowerCase()
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {cName}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                        <span>Tracking / Docket Number</span>
                        <span className="text-[10px] text-slate-400 font-normal">Optional now</span>
                      </label>
                      <Input
                        type="text"
                        placeholder="e.g. ST12345678 or Docket No."
                        value={manualTrackingNumber}
                        onChange={(e) => setManualTrackingNumber(e.target.value)}
                      />
                      <div className="text-[10px] text-slate-400 mt-1">
                        Can also be scanned or entered later after dispatch from orders list.
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 4B. Payment Method Selection */}
            <div className="pt-2 border-t border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  2. Payment Method *
                </span>
                {isTPC ? (
                  <span className="text-[11px] text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                    COD not supported for Professional Courier
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Choose doorstep cash or advance prepaid
                  </span>
                )}
              </div>

              {isTPC ? (
                /* ONLY Pre-Payment Option for Professional Courier */
                <div className="space-y-2.5">
                  <div className="p-3.5 rounded-xl border-2 border-blue-600 bg-white shadow-sm flex items-start gap-3">
                    <div className="text-2xl shrink-0 mt-0.5">💳</div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <div className="font-bold text-slate-900 text-sm">
                          Online Pre-Payment (UPI / Card / Bank Transfer)
                        </div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                          Prepaid Only
                        </span>
                      </div>
                      <div className="text-xs text-blue-900 font-medium mt-1">
                        Collect payment in advance via Google Pay, PhonePe, Paytm, or Net Banking prior to shipment.
                      </div>
                    </div>
                  </div>

                  <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-center gap-2">
                    <span className="text-base">ℹ️</span>
                    <span>
                      <strong>Notice:</strong> The Professional Courier does not offer Cash on Delivery (COD). All orders with this partner must be pre-paid. (Courier API booking will be integrated later).
                    </span>
                  </div>
                </div>
              ) : (
                /* BOTH COD and Online Prepaid for India Post & Manual Courier (ST Courier, DTDC, etc.) */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('COD');
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      paymentMethod === 'COD'
                        ? 'border-ayur-700 bg-ayur-50/60 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="text-2xl mb-1">💵</div>
                    <div className="font-bold text-slate-900 text-sm">Cash on Delivery (COD)</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {courierType === 'MANUAL'
                        ? `Collect payment at doorstep via ${resolvedCourierName} agent`
                        : 'Collect payment at doorstep via Postman'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('ONLINE');
                    }}
                    className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                      paymentMethod === 'ONLINE'
                        ? 'border-emerald-700 bg-emerald-50/60 shadow-sm'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="text-2xl mb-1">💳</div>
                    <div className="font-bold text-slate-900 text-sm">Prepaid UPI / Online</div>
                    <div className="text-xs text-emerald-700 font-semibold mt-0.5">
                      Payment collected online prior to dispatch
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* 4C. Shipping Charge, Advance Paid & COD Amount */}
            <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* 1. Manual Shipping Charge Input */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                    <span>🚚 Shipping Charge (₹)</span>
                    <span className="text-[10px] text-slate-400 font-normal">Default ₹0 (free)</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={shippingCharge}
                      onChange={(e) => setShippingCharge(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    {['0', '50', '69', '100'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setShippingCharge(preset)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          shippingCharge === preset
                            ? 'bg-ayur-800 text-white border-ayur-800'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset === '0' ? '₹0 Free' : `₹${preset}`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Advance Amount Paid Input */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <span>💳 Advance Amount Paid (₹)</span>
                      {parsedAdvance > 0 && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          -₹{parsedAdvance} from Total
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">Enter advance</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min="0"
                      max={finalPayableTotal}
                      placeholder="0"
                      value={advanceAmount}
                      onChange={(e) => {
                        setAdvanceAmount(e.target.value);
                        setCodAmount('');
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    {['0', '200', '300', '500'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setAdvanceAmount(preset === '0' ? '' : preset);
                          setCodAmount('');
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          (preset === '0' && !advanceAmount) || advanceAmount === preset
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset === '0' ? '₹0 None' : `₹${preset}`}
                      </button>
                    ))}
                    {finalPayableTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdvanceAmount(String(finalPayableTotal));
                          setCodAmount('');
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                          advanceAmount === String(finalPayableTotal)
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        Full (₹{finalPayableTotal})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 2: Advance UTR & COD Collect Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                {/* 3. UTR No / Reference No */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                    <span>🏦 Advance UTR / Transaction No</span>
                    <span className="text-[10px] text-slate-400 font-normal">UPI / PhonePe / GPay</span>
                  </label>
                  <Input
                    type="text"
                    placeholder="e.g. 428910284918 or UPI Ref"
                    value={advanceUtr}
                    onChange={(e) => setAdvanceUtr(e.target.value)}
                  />
                  <div className="text-[10px] text-slate-400 mt-1">
                    {parsedAdvance > 0
                      ? 'Stored with order for reconciliation & receipt'
                      : 'Optional transaction UTR if patient sent advance'}
                  </div>
                </div>

                {/* 4. Manual COD Collect Amount (Only for COD) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                    <span>💵 COD Collect Amount (₹)</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      {isTPC ? 'Not Applicable' : 'Auto: Total - Advance'}
                    </span>
                  </label>
                  {!isTPC && paymentMethod === 'COD' ? (
                    <>
                      <Input
                        type="number"
                        min="0"
                        placeholder={`₹${defaultCodToCollect} (default)`}
                        value={codAmount}
                        onChange={(e) => setCodAmount(e.target.value)}
                      />
                      <div className="flex items-center justify-between mt-1.5 text-xs flex-wrap gap-1">
                        <span className="text-slate-700 flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-600 text-[11px]">Doorstep COD:</span>
                          <strong className="text-amber-950 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded font-mono text-xs font-black shadow-2xs">
                            ₹{effectiveCodAmount.toLocaleString()}
                          </strong>
                          {parsedAdvance > 0 && (
                            <span className="text-emerald-700 font-bold text-[10px] bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              (₹{finalPayableTotal.toLocaleString()} Total − ₹{parsedAdvance.toLocaleString()} Adv)
                            </span>
                          )}
                        </span>
                        {codAmount.trim() !== '' && codAmount !== String(defaultCodToCollect) && (
                          <button
                            type="button"
                            onClick={() => setCodAmount('')}
                            className="text-ayur-700 hover:underline font-bold text-[10px] cursor-pointer"
                          >
                            Reset to Balance (₹{defaultCodToCollect.toLocaleString()})
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500 font-medium">
                      {isTPC
                        ? '₹0 (Professional Courier is Pre-Payment Only)'
                        : '₹0 (Prepaid Order — No Doorstep Cash Collection)'}
                    </div>
                  )}
                </div>
              </div>

              {/* Telecaller / Referred By Attribution */}
              <div className="pt-3 border-t border-slate-200/80">
                <div className="flex items-center gap-1.5 mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    3. Telecaller / Booked By (Referral)
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    Prints on shipping label 'REFER BY'
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Select
                      label="Telecaller / Booked By"
                      placeholder="Select Telecaller..."
                      value={selectedTelecallerId}
                      onChange={(e) => handleTelecallerChange(e.target.value)}
                      options={telecallerSelectOptions}
                    />
                  </div>
                  <div>
                    <Input
                      label="Contact Number"
                      placeholder="10 digit contact number"
                      value={selectedTelecallerPhone}
                      onChange={(e) => setSelectedTelecallerPhone(e.target.value)}
                      maxLength={15}
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Telecaller contact number for customer queries & label help banner.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Order Summary & Grand Total Bar */}
        <div className="p-3.5 bg-slate-900 text-white rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-sm">
          <div>
            <div className="text-[11px] text-slate-400 font-medium">Order Summary & Total</div>
            <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="font-bold text-slate-200">Gross Products (MRP): ₹{productsGrossSubtotal.toLocaleString()}</span>
              {!isOfficeOrder && parsedShippingCharge > 0 && <span>• Shipping: ₹{parsedShippingCharge}</span>}
              {!isOfficeOrder && parsedShippingCharge === 0 && <span className="text-emerald-400 font-semibold">• Shipping: ₹0 Free</span>}
              {!isOfficeOrder && (
                <span className="text-cyan-300 font-semibold">• {resolvedCourierName} ({isTPC ? 'Pre-Payment Only' : (paymentMethod === 'COD' ? 'COD' : 'Prepaid')})</span>
              )}
              {isOfficeOrder && (
                <span className="text-purple-300 font-bold">• Office Counter Sale (₹0 Shipping)</span>
              )}
              {totalDiscountAmount > 0 && (
                <>
                  <span>•</span>
                  <span className="text-emerald-400 font-bold">Total Discount: -₹{totalDiscountAmount.toLocaleString()}</span>
                </>
              )}
              {parsedAdvance > 0 && (
                <>
                  <span>•</span>
                  <span className="text-amber-300 font-bold">Advance Paid: -₹{parsedAdvance.toLocaleString()}</span>
                  {advanceUtr && <span className="text-amber-200 font-mono">(UTR: {advanceUtr})</span>}
                </>
              )}
              <span>•</span>
              <span className="text-emerald-300 font-mono">Weight: {formattedTotalWeight}</span>
            </div>
          </div>
          <div className="text-left sm:text-right pt-2 sm:pt-0 border-t sm:border-t-0 border-white/10 flex flex-col items-start sm:items-end justify-center min-w-[200px]">
            {!isOfficeOrder && !isTPC && paymentMethod === 'COD' ? (
              <>
                <div className="text-[11px] uppercase font-black text-amber-300 tracking-wider flex items-center gap-1.5">
                  <span>💵 COD TO COLLECT:</span>
                  {parsedAdvance > 0 && (
                    <span className="text-[10px] font-bold text-emerald-300 bg-emerald-950/80 border border-emerald-500/40 px-1.5 py-0.2 rounded lowercase">
                      -₹{parsedAdvance.toLocaleString()} adv
                    </span>
                  )}
                </div>
                <div className="text-3xl sm:text-4xl font-black text-amber-400 font-mono tracking-tight leading-none my-1">
                  ₹{effectiveCodAmount.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono font-medium flex items-center gap-1.5 flex-wrap justify-start sm:justify-end">
                  <span className="text-slate-300 font-bold">Gross MRP: ₹{productsGrossSubtotal.toLocaleString()}</span>
                  {parsedShippingCharge > 0 && <span>• Ship: ₹{parsedShippingCharge}</span>}
                  <span>• Order Total: ₹{finalPayableTotal.toLocaleString()}</span>
                  {parsedAdvance > 0 && (
                    <span className="text-emerald-400 font-bold">
                      • Adv: -₹{parsedAdvance.toLocaleString()}
                    </span>
                  )}
                </div>
              </>
            ) : !isOfficeOrder && (isTPC || paymentMethod === 'ONLINE') ? (
              <>
                <div className="text-[11px] uppercase font-bold text-cyan-300 tracking-wider">
                  Prepaid Order Total
                </div>
                <div className="text-3xl font-black text-emerald-400 font-mono tracking-tight leading-none my-1">
                  ₹{finalPayableTotal.toLocaleString()}
                </div>
                <div className="text-[11px] text-emerald-300 font-semibold font-mono">
                  ✓ Full Pre-Payment (₹0 COD)
                </div>
              </>
            ) : isOfficeOrder ? (
              <>
                <div className="text-[11px] uppercase font-bold text-purple-300 tracking-wider">
                  Counter Sale ({paymentMethod})
                </div>
                <div className="text-3xl font-black text-purple-300 font-mono tracking-tight leading-none my-1">
                  ₹{finalPayableTotal.toLocaleString()}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Office Desk Handover
                </div>
              </>
            ) : (
              <div className="text-2xl font-black text-emerald-400 font-mono">
                ₹{finalPayableTotal.toLocaleString()}
              </div>
            )}
          </div>
        </div>

        {/* SECTION 5: 📱 Patient App — my.shanthiayurvedas.com */}
        <div className="p-4 bg-purple-50/70 rounded-2xl border border-purple-200 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-purple-900 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-purple-700" />
              <span>Patient App — my.shanthiayurvedas.com</span>
            </div>
            <span className="text-[10px] text-purple-700 font-semibold">
              💵 COD → Basic features now • Full access after delivery
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="appReg"
              checked={registerPatientApp}
              onChange={(e) => setRegisterPatientApp(e.target.checked)}
              className="w-4 h-4 text-purple-700 rounded border-purple-300 focus:ring-purple-500 cursor-pointer"
            />
            <label htmlFor="appReg" className="text-xs text-purple-900 font-medium cursor-pointer">
              Register patient on app (Patient said yes to app?)
            </label>
          </div>
        </div>

        {/* SECTION 6: 📝 Notes */}
        <Input
          label="Notes"
          placeholder="Special instructions / patient medical dietary notes..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

      </form>

      {/* Direct Counter Printable Invoice Modal (if not intercepted by parent) */}
      {createdOrderForInvoice && (
        <PrintableInvoiceModal
          isOpen={Boolean(createdOrderForInvoice)}
          onClose={() => {
            setCreatedOrderForInvoice(null);
            onClose();
          }}
          order={createdOrderForInvoice}
          autoPrint={true}
        />
      )}
    </Modal>
  );
}

export default OrderCreateModal;
