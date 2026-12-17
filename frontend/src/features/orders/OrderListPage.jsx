import { useDebouncedValue } from '../../hooks/useDebouncedValue.js';
import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Eye,
  ShoppingBag,
  Package,
  Loader2,
  Trash2,
  AlertTriangle,
  FileSpreadsheet,
  Scan,
  Download,
  Phone,
  MessageSquare,
  Clock,
  MapPin,
  Zap,
  CheckCircle2,
  Pencil,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Filter,
  UserCheck,
  Headphones
} from 'lucide-react';
import apiClient from '../../api/apiClient.js';
import { usePermissions } from '../../hooks/usePermissions.js';
import { useBranch } from '../../context/BranchContext.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Badge } from '../../components/common/Badge.jsx';
import { Pagination } from '../../components/common/Pagination.jsx';
import { CustomSelect } from '../../components/common/CustomSelect.jsx';
import { OrderCreateModal } from './OrderCreateModal.jsx';
import { CustomerProfileModal } from '../customers/CustomerProfileModal.jsx';
import { PrintableInvoiceModal } from './PrintableInvoiceModal.jsx';
import { PrintableShippingLabelModal } from './PrintableShippingLabelModal.jsx';
import { ExcelImportModal } from './ExcelImportModal.jsx';
import { ExcelExportModal } from './ExcelExportModal.jsx';
import { BarcodeScanStationModal } from './BarcodeScanStationModal.jsx';
import { IndiaPostModuleModal } from './IndiaPostModuleModal.jsx';
import { BulkShippingLabelsModal } from './BulkShippingLabelsModal.jsx';
import { SimplePipelineTrack } from '../../components/common/SimpleProgressBar.jsx';
import { exportToExcel, exportToCSV } from '../../utils/exportUtils.js';
import { DateRangeFilter } from '../../components/common/DateRangeFilter.jsx';
import { ExportButton } from '../../components/common/ExportButton.jsx';
import { OrdersFullTableView } from './OrdersFullTableView.jsx';
import { getEffectiveCodAmount } from '../../utils/orderUtils.js';

// Status styling configuration
const STATUS_META = {
  NEW:                { label: 'New',               badge: 'primary',  bg: 'bg-blue-50 text-blue-700 border-blue-200' },
  CONFIRMED:          { label: 'Confirmed',         badge: 'info',     bg: 'bg-sky-50 text-sky-700 border-sky-200' },
  PROCESSING:         { label: 'Processing',        badge: 'warning',  bg: 'bg-amber-50 text-amber-700 border-amber-200' },
  READY_FOR_PACKING:  { label: 'Ready for Packing', badge: 'warning',  bg: 'bg-orange-50 text-orange-700 border-orange-200' },
  PACKED:             { label: 'Packed',            badge: 'purple',   bg: 'bg-purple-50 text-purple-700 border-purple-200' },
  READY_FOR_DISPATCH: { label: 'Ready to Dispatch', badge: 'info',     bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  DISPATCHED:         { label: 'Shipped',           badge: 'info',     bg: 'bg-blue-50 text-blue-700 border-blue-200' },
  IN_TRANSIT:         { label: 'In Transit',        badge: 'info',     bg: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  OUT_FOR_DELIVERY:   { label: 'Out for Delivery',  badge: 'primary',  bg: 'bg-violet-50 text-violet-700 border-violet-200' },
  DELIVERED:          { label: 'Delivered',         badge: 'emerald',  bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  DELIVERY_FAILED:    { label: 'Delivery Failed',   badge: 'danger',   bg: 'bg-rose-50 text-rose-700 border-rose-200' },
  RTO:                { label: 'RTO Return',        badge: 'danger',   bg: 'bg-red-50 text-red-700 border-red-200' },
  CANCELLED:          { label: 'Cancelled',         badge: 'neutral',  bg: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const ALL_STATUS_OPTIONS = [
  { value: 'NEW', label: 'New' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'PROCESSING', label: 'Processing' },
  { value: 'READY_FOR_PACKING', label: 'Ready for Packing' },
  { value: 'PACKED', label: 'Packed' },
  { value: 'READY_FOR_DISPATCH', label: 'Ready to Dispatch' },
  { value: 'DISPATCHED', label: 'Shipped / Dispatched' },
  { value: 'IN_TRANSIT', label: 'In Transit' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'DELIVERY_FAILED', label: 'Delivery Failed' },
  { value: 'RTO', label: 'RTO Return' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All Statuses (Filter)' },
  ...ALL_STATUS_OPTIONS,
];

const SORT_OPTIONS = [
  { value: 'createdAt-desc', label: '📅 Date: Newest First' },
  { value: 'createdAt-asc', label: '📅 Date: Oldest First' },
  { value: 'grandTotal-desc', label: '💰 Amount: High to Low' },
  { value: 'grandTotal-asc', label: '💰 Amount: Low to High' },
  { value: 'customer-asc', label: '👤 Customer: A to Z' },
  { value: 'customer-desc', label: '👤 Customer: Z to A' },
  { value: 'status-asc', label: '🏷️ Status (A-Z)' },
  { value: 'orderNumber-asc', label: '🔢 Order Number (A-Z)' },
];

export function OrderListPage({ hideHeader = false, callerId } = {}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission, isOwner, isManager, isDistributor, role, user } = usePermissions();
  const { selectedBranchId, branches } = useBranch();

  // Full View table is strictly reserved for Manager and Owner. Telecallers are restricted to Card View.
  const isTelecaller = role === 'TELECALLER' || Boolean(callerId);
  const canAccessFullView = (isOwner || isManager) && !isTelecaller;

  // Filters & Sorting State
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [districtFilter, setDistrictFilter] = useState('');
  const [selectedTelecallerFilter, setSelectedTelecallerFilter] = useState(searchParams.get('telecallerId') || '');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [viewMode, setViewModeState] = useState(() => {
    return canAccessFullView && searchParams.get('orderView') === 'full' ? 'full' : 'card';
  });
  const [selectedCustomerForProfile, setSelectedCustomerForProfile] = useState(null);

  // Auto-correct viewMode and clean URL if an unauthorized user attempts to open orderView=full
  useEffect(() => {
    if (!canAccessFullView) {
      if (viewMode === 'full') {
        setViewModeState('card');
      }
      if (searchParams.get('orderView') === 'full') {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('orderView');
          return next;
        }, { replace: true });
      }
    }
  }, [canAccessFullView, viewMode, searchParams, setSearchParams]);

  const setViewMode = (mode) => {
    if (mode === 'full' && !canAccessFullView) {
      return;
    }
    setViewModeState(mode);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (mode === 'full') {
        next.set('orderView', 'full');
      } else {
        next.delete('orderView');
      }
      return next;
    });
  };

  const debouncedSearch = useDebouncedValue(search);

  const handleHeaderSort = (field) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('desc');
    }
    setPage(1);
  };

  const handleExportOrders = async (format = 'excel') => {
    try {
      showToast('⏳ Preparing orders for export...');
      let exportOrdersList = [];

      if (selectedOrderIds.length > 0) {
        exportOrdersList = orders.filter((o) => selectedOrderIds.includes(o._id));
      } else {
        const effectiveTelecallerId = selectedTelecallerFilter || callerId;
        const params = {
          export: true,
          sortBy,
          sortOrder
        };
        if (effectiveTelecallerId && effectiveTelecallerId !== 'ALL' && effectiveTelecallerId !== 'undefined' && effectiveTelecallerId !== 'null') {
          params.telecallerId = effectiveTelecallerId;
        }
        if (search?.trim()) params.search = search.trim();
        if (statusFilter && statusFilter !== 'ALL') params.status = statusFilter;
        if (districtFilter && districtFilter !== 'ALL') params.district = districtFilter;
        if (startDate && startDate !== 'undefined' && startDate !== 'null') params.startDate = startDate;
        if (endDate && endDate !== 'undefined' && endDate !== 'null') params.endDate = endDate;
        if (selectedBranchId && selectedBranchId !== 'ALL' && selectedBranchId !== 'MAIN' && selectedBranchId !== 'undefined' && selectedBranchId !== 'null') {
          params.branchId = selectedBranchId;
        }

        const res = await apiClient.get('/orders', { params });
        exportOrdersList = res.data?.data || orders;
      }

      if (exportOrdersList.length === 0) {
        showToast('⚠️ No orders found to export');
        return;
      }

      const rows = exportOrdersList.map((ord, idx) => {
        const pat = ord.patientDetails || {};
        const addr = ord.deliveryAddress || {};
        const customerName = pat.patientName || ord.customerId?.name || 'Customer';
        const mobile = pat.mobile || ord.customerId?.mobile || addr.phone || '';
        const itemsStr = ord.items?.map((i) => `${i.productName} (x${i.quantity})`).join(', ') || 'Ayurvedic Medicine';

        return {
          'S.No': idx + 1,
          'Order Number': ord.orderNumber,
          'Order Date': new Date(ord.createdAt).toLocaleDateString('en-GB'),
          'Customer Name': customerName,
          'Mobile': mobile,
          'Alt Mobile': pat.alternateMobile || '',
          'Products Summary': itemsStr,
          'Total Amount (₹)': ord.grandTotal || 0,
          'Advance Paid (₹)': ord.advanceAmount || 0,
          'COD Collect (₹)': getEffectiveCodAmount(ord),
          'Payment Method': ord.paymentMethod || 'COD',
          'Payment Status': ord.paymentStatus || 'PENDING',
          'Order Status': ord.status,
          'Street Address': addr.street || '',
          'Landmark': addr.landmark || '',
          'City': addr.city || 'Hosur',
          'District': addr.district || 'Krishnagiri',
          'State': addr.state || 'Tamil Nadu',
          'Pincode': addr.pincode || '',
          'Tracking Number': ord.trackingNumber || '',
          'Branch': ord.branchId?.name || 'Hosur Main Hub'
        };
      });

      const filePrefix = `Shanthi_Orders_${startDate ? `${startDate}_to_${endDate || 'today'}` : 'All'}`;
      if (format === 'excel') {
        exportToExcel(rows, filePrefix, 'Orders');
      } else {
        exportToCSV(rows, filePrefix);
      }
      showToast(`✓ Exported ${rows.length} order(s) successfully!`);
    } catch (err) {
      console.error('Export error:', err);
      showToast('⚠️ Failed to export orders');
    }
  };

  // Multi-Selection State
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [bulkStatusToApply, setBulkStatusToApply] = useState('');
  const [forceRevertChecked, setForceRevertChecked] = useState(false);
  const [assignVerifierId, setAssignVerifierId] = useState('');
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);

  // Status Change Confirmation Dialog State
  const [statusChangeConfirm, setStatusChangeConfirm] = useState(null); // { orderId, newStatus, orderNumber, currentStatus, forceRevert }
  const [dispatchTrackingInput, setDispatchTrackingInput] = useState('');

  // Modals State
  const [createModalOpen, setCreateModalOpen] = useState(searchParams.get('new') === 'true');
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [excelExportOpen, setExcelExportOpen] = useState(false);
  const [scanStationOpen, setScanStationOpen] = useState(false);
  const [indiaPostModalOpen, setIndiaPostModalOpen] = useState(false);
  const [bulkLabelsModalOpen, setBulkLabelsModalOpen] = useState(false);

  // Single order action modals
  const [selectedOrderForInvoice, setSelectedOrderForInvoice] = useState(null);
  const [selectedOrderForLabel, setSelectedOrderForLabel] = useState(null);
  const [selectedOrderForDelete, setSelectedOrderForDelete] = useState(null);
  const [selectedOrderForEdit, setSelectedOrderForEdit] = useState(null);
  const [editFormData, setEditFormData] = useState({
    patientName: '',
    fatherName: '',
    mobile: '',
    alternateMobile: '',
    street: '',
    landmark: '',
    village: '',
    taluk: '',
    city: '',
    district: '',
    state: 'Tamil Nadu',
    pincode: '',
    paymentMethod: 'COD',
    paymentStatus: 'COD_PENDING',
    status: 'NEW',
    trackingNumber: '',
    courierName: 'India Post',
    notes: '',
    grandTotal: ''
  });

  // Notification Toast
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 4000);
  };

  const effectiveTelecallerId = selectedTelecallerFilter || callerId;

  // Fetch Live Metrics Summary for Top Ribbon
  const { data: metricsResponse, refetch: refetchMetrics } = useQuery({
    queryKey: ['order-metrics-summary', selectedBranchId, effectiveTelecallerId],
    queryFn: async () => {
      const params = {};
      if (effectiveTelecallerId && effectiveTelecallerId !== 'ALL' && effectiveTelecallerId !== 'undefined' && effectiveTelecallerId !== 'null') {
        params.telecallerId = effectiveTelecallerId;
      }
      if (selectedBranchId && selectedBranchId !== 'ALL' && selectedBranchId !== 'MAIN' && selectedBranchId !== 'undefined' && selectedBranchId !== 'null') {
        params.branchId = selectedBranchId;
      }
      const res = await apiClient.get('/orders/metrics-summary', { params });
      return res.data?.data || {};
    },
    enabled: Boolean(user),
    refetchInterval: 15000
  });

  // Fetch Distinct Districts for Filter
  const { data: districtsResponse } = useQuery({
    queryKey: ['order-districts', selectedBranchId],
    queryFn: async () => {
      const res = await apiClient.get('/orders/districts');
      const _rd = res.data?.data; return Array.isArray(_rd) ? _rd : [];
    },
    enabled: Boolean(user)
  });

  // Fetch Telecallers for Assignment Dropdown
  const { data: telecallersResponse } = useQuery({
    queryKey: ['active-telecallers', selectedBranchId],
    queryFn: async () => {
      try {
        const res = await apiClient.get('/users', { params: { role: 'TELECALLER' } });
        const _rd = res.data?.data; return Array.isArray(_rd) ? _rd : [];
      } catch (e) {
        return [];
      }
    },
    enabled: Boolean(user)
  });

  // Fetch Products for Filter
  const { data: productsResponse } = useQuery({
    queryKey: ['active-products-catalog'],
    queryFn: async () => {
      try {
        const res = await apiClient.get('/products', { params: { limit: 100 } });
        const _rd = res.data?.data; return Array.isArray(_rd) ? _rd : [];
      } catch (e) {
        return [];
      }
    },
    enabled: Boolean(user)
  });

  // Fetch Paginated Orders
  const { data: ordersResponse, isLoading, refetch: refetchOrders } = useQuery({
    queryKey: ['orders', effectiveTelecallerId, page, debouncedSearch, statusFilter, districtFilter, startDate, endDate, sortBy, sortOrder, selectedBranchId],
    queryFn: async () => {
      const params = { page, limit: 15, sortBy, sortOrder };
      if (effectiveTelecallerId && effectiveTelecallerId !== 'ALL' && effectiveTelecallerId !== 'undefined' && effectiveTelecallerId !== 'null') {
        params.telecallerId = effectiveTelecallerId;
      }
      if (debouncedSearch?.trim()) params.search = debouncedSearch.trim();
      if (statusFilter && statusFilter !== 'ALL') params.status = statusFilter;
      if (districtFilter && districtFilter !== 'ALL') params.district = districtFilter;
      if (startDate && startDate !== 'undefined' && startDate !== 'null') params.startDate = startDate;
      if (endDate && endDate !== 'undefined' && endDate !== 'null') params.endDate = endDate;
      if (selectedBranchId && selectedBranchId !== 'ALL' && selectedBranchId !== 'MAIN' && selectedBranchId !== 'undefined' && selectedBranchId !== 'null') {
        params.branchId = selectedBranchId;
      }
      const res = await apiClient.get('/orders', { params });
      return res.data;
    },
    enabled: Boolean(user)
  });

  const orders = Array.isArray(ordersResponse?.data) ? ordersResponse?.data : [];
  const meta = ordersResponse?.pagination || { page: 1, totalPages: 1, total: 0, totalRevenue: 0 };
  const districts = districtsResponse || [];
  const telecallers = telecallersResponse || [];
  const products = productsResponse || [];
  const metrics = metricsResponse || {};
  const telecallerCounts = metrics?.telecallerCounts || {};

  const telecallerOptions = [
    { value: '', label: 'All Telecallers' },
    ...telecallers.map((tc) => {
      const count = telecallerCounts[tc._id] || 0;
      return {
        value: tc._id,
        label: `${tc.name} (${count} ${count === 1 ? 'order' : 'orders'})`
      };
    })
  ];

  // Bulk Status Update Mutation
  const bulkStatusMutation = useMutation({
    mutationFn: ({ orderIds, status, forceRevert }) =>
      apiClient.patch('/orders/bulk-status', { orderIds, status, forceRevert }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      setSelectedOrderIds([]);

      const data = res.data?.data || {};
      if (data.failedCount > 0 && data.successCount === 0) {
        showToast(`⚠️ Could not update: ${data.failed?.[0]?.error || 'Transition not allowed for selected status'}`);
      } else if (data.failedCount > 0) {
        showToast(`⚠️ Updated ${data.successCount} order(s), but ${data.failedCount} failed`);
      } else {
        showToast(`✓ Updated ${data.successCount || 'all'} order(s) to ${STATUS_META[bulkStatusToApply]?.label || bulkStatusToApply}`);
      }
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Bulk transition failed'}`);
    }
  });

  // Bulk Assign Verification Mutation
  const bulkAssignMutation = useMutation({
    mutationFn: ({ orderIds, telecallerId }) =>
      apiClient.patch('/orders/bulk-assign', { orderIds, telecallerId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      setSelectedOrderIds([]);
      showToast('✓ Selected orders assigned to telecaller for verification');
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Assignment failed'}`);
    }
  });

  // Bulk Verify Mutation
  const bulkVerifyMutation = useMutation({
    mutationFn: ({ orderIds }) => apiClient.patch('/orders/bulk-verify', { orderIds }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      setSelectedOrderIds([]);
      showToast('✓ Selected orders marked as verified & confirmed');
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Verification failed'}`);
    }
  });

  // Auto Dispatch Mutation
  const autoDispatchMutation = useMutation({
    mutationFn: () => apiClient.post('/orders/auto-dispatch'),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      showToast(`✓ ${res.data?.data?.count || 0} packed orders auto-dispatched successfully!`);
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Auto dispatch failed'}`);
    }
  });

  // Single Order Status Transition
  const singleTransitionMutation = useMutation({
    mutationFn: ({ orderId, status, forceRevert, trackingNumber, courierName }) =>
      apiClient.patch(`/orders/${orderId}/transition`, { status, forceRevert, trackingNumber, courierName }),
    onSuccess: (_, { status }) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      showToast(`✓ Order status updated to ${STATUS_META[status]?.label || status}`);
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Status transition failed'}`);
    }
  });

  // Delete Order Mutation
  const deleteMutation = useMutation({
    mutationFn: (orderId) => apiClient.delete(`/orders/${orderId}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      setSelectedOrderForDelete(null);
      showToast('✓ Order deleted and stock released');
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Failed to delete order'}`);
    }
  });

  // Bulk Delete Orders Mutation
  const bulkDeleteMutation = useMutation({
    mutationFn: (orderIds) =>
      apiClient.post('/orders/bulk-delete', {
        orderIds,
        force: Boolean(isOwner || isManager)
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      setSelectedOrderIds([]);
      setIsBulkDeleteModalOpen(false);
      showToast(`✓ Successfully deleted ${res.data?.data?.deletedCount ?? selectedOrderIds.length} orders and released stock`);
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Failed to bulk delete orders'}`);
    }
  });

  // Update Order Mutation
  const updateOrderMutation = useMutation({
    mutationFn: ({ orderId, payload }) => apiClient.patch(`/orders/${orderId}`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refetchOrders();
      refetchMetrics();
      setSelectedOrderForEdit(null);
      showToast('✓ Order details updated successfully');
    },
    onError: (err) => {
      showToast(`⚠️ ${err?.response?.data?.message || 'Failed to update order'}`);
    }
  });

  const handleOpenEditOrder = (order) => {
    setSelectedOrderForEdit(order);
    const addr = order.deliveryAddress || {};
    const patient = order.patientDetails || {};
    setEditFormData({
      patientName: patient.patientName || order.customer?.name || order.customerName || '',
      fatherName: patient.fatherName || '',
      mobile: patient.mobile || order.customer?.mobile || order.customerPhone || '',
      alternateMobile: patient.alternateMobile || '',
      street: addr.street || '',
      landmark: addr.landmark || '',
      village: addr.village || '',
      taluk: addr.taluk || '',
      district: addr.district || 'Krishnagiri',
      city: addr.city || 'Hosur',
      state: addr.state || 'Tamil Nadu',
      pincode: addr.pincode || '635109',
      paymentMethod: order.paymentMethod || 'COD',
      paymentStatus: order.paymentStatus || 'COD_PENDING',
      status: order.status || 'NEW',
      trackingNumber: order.trackingNumber === 'Pending' ? '' : (order.trackingNumber || ''),
      courierName: order.courierName || 'India Post',
      notes: order.notes || '',
      grandTotal: order.grandTotal || ''
    });
  };

  // Selection toggles
  const handleSelectAll = (e) => {
    if (e.target.checked) {
      setSelectedOrderIds(orders.map((o) => o._id));
    } else {
      setSelectedOrderIds([]);
    }
  };

  const handleToggleSelectOrder = (id) => {
    setSelectedOrderIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleApplyBulkStatus = () => {
    if (!bulkStatusToApply) {
      showToast('⚠️ Please select a target status from the dropdown');
      return;
    }
    if (selectedOrderIds.length === 0) {
      showToast('⚠️ Please select at least one order using the checkboxes below');
      return;
    }
    const postDispatchStates = ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO'];
    if (postDispatchStates.includes(bulkStatusToApply)) {
      const ordersWithoutAwb = (orders || []).filter((o) => {
        if (!selectedOrderIds.includes(o._id)) return false;
        const isTPC = (o.courierName || '').toLowerCase().includes('professional') || (o.courierName || '').toLowerCase().includes('tpc');
        if (!isTPC) return false; // India Post does not require pre-generated AWB
        return !o.trackingNumber || o.trackingNumber.trim() === '' || o.trackingNumber.toUpperCase() === 'PENDING';
      });
      if (ordersWithoutAwb.length > 0) {
        showToast(`⚠️ Cannot transition to ${bulkStatusToApply}: ${ordersWithoutAwb.length} TPC order(s) do not have an AWB number. Please generate TPC AWB numbers first.`);
        return;
      }
    }
    bulkStatusMutation.mutate({
      orderIds: selectedOrderIds,
      status: bulkStatusToApply,
      forceRevert: forceRevertChecked || isOwner || isManager || isDistributor
    });
  };

  const handleApplyBulkAssign = () => {
    if (!assignVerifierId) return;
    if (selectedOrderIds.length === 0) {
      showToast('⚠️ Please select at least one order to assign');
      return;
    }
    bulkAssignMutation.mutate({
      orderIds: selectedOrderIds,
      telecallerId: assignVerifierId
    });
  };

  const handleApplyBulkVerify = () => {
    if (selectedOrderIds.length === 0) {
      showToast('⚠️ Please select at least one order to verify');
      return;
    }
    bulkVerifyMutation.mutate({ orderIds: selectedOrderIds });
  };

  const isAllSelected = orders.length > 0 && selectedOrderIds.length === orders.length;

  const activeBranchName = selectedBranchId === 'ALL'
    ? 'All Branches'
    : (branches?.find((b) => String(b._id || b.id) === String(selectedBranchId))?.name || user?.branchName || 'Hosur');
  const userDisplayName = (callerId && telecallersResponse?.length)
    ? (telecallersResponse.find((t) => t._id === callerId)?.name || user?.name || 'Telecaller')
    : (user?.name || (isTelecaller ? 'Telecaller' : 'Central Hub'));

  return (
    <div className="space-y-4 pb-12 font-sans">
      {canAccessFullView && viewMode === 'full' ? (
        <OrdersFullTableView
          orders={orders}
          metrics={metrics}
          meta={meta}
          telecallers={telecallers}
          districts={districts}
          products={products}
          user={user}
          onSwitchView={() => setViewMode('card')}
          onOpenCreateOrder={() => setCreateModalOpen(true)}
          onOpenExcelImport={() => setExcelImportOpen(true)}
          onOpenIndiaPostModal={() => setIndiaPostModalOpen(true)}
          onOpenBulkLabels={() => setBulkLabelsModalOpen(true)}
          onSelectInvoice={(order) => setSelectedOrderForInvoice(order)}
          onSelectLabel={(order) => setSelectedOrderForLabel(order)}
          onSelectEdit={(order) => handleOpenEditOrder(order)}
          onSelectDelete={(order) => setSelectedOrderForDelete(order)}
          onOpenBulkDelete={() => setIsBulkDeleteModalOpen(true)}
          onSelectCustomerProfile={(cust) => setSelectedCustomerForProfile(cust)}
          selectedOrderIds={selectedOrderIds}
          onToggleSelectOrder={handleToggleSelectOrder}
          onSelectAll={handleSelectAll}
          isAllSelected={isAllSelected}
          bulkStatusMutation={bulkStatusMutation}
          singleTransitionMutation={singleTransitionMutation}
          autoDispatchMutation={autoDispatchMutation}
          exportOrders={handleExportOrders}
          search={search}
          setSearch={setSearch}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          districtFilter={districtFilter}
          setDistrictFilter={setDistrictFilter}
          startDate={startDate}
          setStartDate={setStartDate}
          endDate={endDate}
          setEndDate={setEndDate}
          refetchOrders={refetchOrders}
        />
      ) : (
        <>
          {/* 1. Header Profile & Title Bar (hidden when embedded in Manager View) */}
          {!hideHeader && (
            <div className="bg-white text-slate-900 p-3.5 sm:p-5 rounded-2xl shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border border-slate-200/90">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
                    {userDisplayName}
                  </h2>
                  <span className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wider shrink-0 ${
                    isTelecaller
                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}>
                    {isTelecaller ? 'TELECALLER' : (role || 'MANAGER')} · {activeBranchName}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {isTelecaller
                    ? 'Telecaller Orders Hub · Direct Customer Orders & Bookings'
                    : 'Central Orders Hub & Logistics Dispatch Station'}
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto">
                {isTelecaller ? (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs shadow-xs flex-1 sm:flex-initial"
                      icon={Plus}
                      onClick={() => setCreateModalOpen(true)}
                    >
                      New Order
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex-1 sm:flex-initial"
                      icon={Download}
                      onClick={() => setExcelExportOpen(true)}
                    >
                      Export
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold flex-1 sm:flex-initial"
                      onClick={() => navigate('/reports')}
                    >
                      👔 Boss View
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold flex-1 sm:flex-initial"
                      onClick={() => navigate('/inventory')}
                    >
                      📦 Stock Ledger
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

      {/* ── Bento KPI Metrics Grid ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
        <div className="bento-card flex flex-col gap-0.5">
          <div className="bento-metric-title">Today's Sales</div>
          <div className="text-xl font-semibold font-mono text-slate-900 tracking-tight">₹{(metrics.todayRev ?? 0).toLocaleString()}</div>
          <div className="text-[10px] text-emerald-600 font-medium">+{metrics.todayOrdersCount ?? 0} orders today</div>
        </div>

        <div className="bento-card flex flex-col gap-0.5">
          <div className="bento-metric-title">Total Orders</div>
          <div className="text-xl font-semibold font-mono text-emerald-700 tracking-tight">{metrics.totalOrders ?? meta.total ?? 0}</div>
          <div className="text-[10px] text-slate-400 font-medium">Verified bookings</div>
        </div>

        <div className="bento-card flex flex-col gap-0.5">
          <div className="bento-metric-title">In Transit</div>
          <div className="text-xl font-semibold font-mono text-indigo-600 tracking-tight">{metrics.shippedCount ?? 0}</div>
          <div className="text-[10px] text-slate-400 font-medium">Active courier dispatch</div>
        </div>

        <div className="bento-card flex flex-col gap-0.5">
          <div className="bento-metric-title">Packed</div>
          <div className="text-xl font-semibold font-mono text-purple-600 tracking-tight">{metrics.packedCount ?? 0}</div>
          <div className="text-[10px] text-slate-400 font-medium">Awaiting dispatch</div>
        </div>

        <div className="bento-card flex flex-col gap-0.5">
          <div className="bento-metric-title">Verification Queue</div>
          <div className="text-xl font-semibold font-mono text-amber-600 tracking-tight">{metrics.toVerifyCount ?? 0}</div>
          <div className="text-[10px] text-slate-400 font-medium">Unverified bookings</div>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => navigate('/leads')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate('/leads'); } }}
          className="bento-card flex flex-col gap-0.5 cursor-pointer hover:border-blue-400 hover:shadow-xs transition group"
          title="Click to open All Leads page"
        >
          <div className="flex items-center justify-between">
            <span className="bento-metric-title group-hover:text-blue-700">Total Leads</span>
            <span className="text-[10px] text-blue-600 font-bold group-hover:underline">Open →</span>
          </div>
          <div className="text-xl font-semibold font-mono text-slate-800 tracking-tight">{metrics.totalLeads ?? 0}</div>
          <div className="text-[10px] text-slate-400 font-medium">Inbound inquiries</div>
        </div>
      </div>

      {/* Fulfillment Pipeline (Warehouse Dispatch Desk - Hidden for Telecaller) */}
      {!isTelecaller && (
        <div className="bento-card space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 tracking-tight flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-emerald-700" strokeWidth={1.75} />
              Fulfillment Pipeline
            </span>
            <span className="text-[11px] font-medium text-slate-400">Live Stage Distribution</span>
          </div>
          <SimplePipelineTrack
            segments={[
              { label: 'New', count: metrics.newOrdersCount ?? 0, bgColor: 'bg-blue-500', indicatorColor: 'bg-blue-500' },
              { label: 'Packed', count: metrics.packedCount ?? 0, bgColor: 'bg-purple-500', indicatorColor: 'bg-purple-500' },
              { label: 'In Transit', count: metrics.shippedCount ?? 0, bgColor: 'bg-indigo-500', indicatorColor: 'bg-indigo-500' },
              { label: 'Delivered', count: metrics.deliveredOrdersCount ?? 0, bgColor: 'bg-emerald-500', indicatorColor: 'bg-emerald-500' },
              { label: 'RTO', count: metrics.rtoOrdersCount ?? 0, bgColor: 'bg-rose-500', indicatorColor: 'bg-rose-500' }
            ]}
          />
        </div>
      )}

      {/* 3. Low Stock Alert Banner (Hidden for Telecaller) */}
      {!isTelecaller && Boolean(metrics.lowStockCount !== undefined) && (
        <div
          onClick={() => navigate('/inventory')}
          className="bg-amber-50/80 hover:bg-amber-100/70 border border-amber-200 text-amber-800 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-semibold cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>{metrics.lowStockCount ?? 0} products low on stock</span>
          </div>
          <span className="text-amber-900 underline font-bold text-[11px]">View Stock &rarr;</span>
        </div>
      )}

      {/* 4. Action Buttons Ribbon */}
      <div className="crm-table-wrap flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1.5 scrollbar-none sm:flex-wrap">
        {canAccessFullView && (
          <button
            type="button"
            onClick={() => setViewMode('full')}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#1b4332] hover:bg-[#143225] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <span>📋 Full View</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#00695c] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ring-1 ring-teal-400"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Order</span>
        </button>

        {!isTelecaller && (
          <button
            type="button"
            onClick={() => navigate('/scan-tracker')}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#1e88e5] hover:bg-[#1565c0] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <Scan className="w-3.5 h-3.5" />
            <span>Scan</span>
          </button>
        )}

        {!isTelecaller && (
          <button
            type="button"
            onClick={() => setIndiaPostModalOpen(true)}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#b78103] hover:bg-[#966a02] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <span>📮 India Post</span>
          </button>
        )}

        {!isTelecaller && (
          <button
            type="button"
            onClick={() => setExcelImportOpen(true)}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#2e7d32] hover:bg-[#1b5e20] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Import</span>
          </button>
        )}

        {!isTelecaller && (
          <button
            type="button"
            onClick={() => {
              setStatusFilter('');
              setDistrictFilter('');
              setSearch('');
              setPage(1);
              showToast('Showing all online & counter orders');
            }}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-[#7b1fa2] hover:bg-[#6a1b9a] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <span>🌐 Online</span>
          </button>
        )}

        {!isTelecaller && (
          <Button
            size="sm"
            variant="secondary"
            className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs shrink-0 sm:ml-auto shadow-xs"
            icon={Download}
            onClick={() => setExcelExportOpen(true)}
          >
            Export
          </Button>
        )}
      </div>

      {/* 5. Bulk Action Toolbar */}
      <div className={`rounded-xl p-2.5 sm:p-3 flex flex-col gap-2.5 text-xs border transition-all ${
        selectedOrderIds.length > 0
          ? 'bg-amber-50/90 border-amber-300 shadow-sm ring-1 ring-amber-300'
          : 'bg-slate-50 border-slate-200'
      }`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          {/* Select All Checkbox */}
          <label className="flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer select-none bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 shadow-xs shrink-0 self-start sm:self-auto">
            <input
              type="checkbox"
              checked={isAllSelected}
              onChange={handleSelectAll}
              className="w-4 h-4 rounded text-ayur-600 focus:ring-ayur-500 cursor-pointer"
            />
            <span>Select All</span>
            {selectedOrderIds.length > 0 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                {selectedOrderIds.length} Selected
              </span>
            )}
          </label>

          {/* Batch Actions – responsive wrap without clipping */}
          <div className="flex flex-wrap items-center gap-1.5 flex-1 sm:justify-end">
            <div className="w-full xs:w-auto xs:min-w-[170px] sm:min-w-[210px]">
              <CustomSelect
                disabled={selectedOrderIds.length === 0}
                value={bulkStatusToApply}
                onChange={(e) => setBulkStatusToApply(e.target.value)}
                options={ALL_STATUS_OPTIONS}
                placeholder={
                  selectedOrderIds.length === 0
                    ? 'Check orders first'
                    : 'Choose new status...'
                }
                size="sm"
                align="left"
                minWidth="min-w-full sm:min-w-[210px]"
                className={`font-semibold ${
                  selectedOrderIds.length === 0
                    ? 'bg-slate-100 border-slate-200 text-slate-400'
                    : 'bg-white border-amber-400 text-slate-800'
                }`}
              />
            </div>

            <Button
              size="sm"
              variant="secondary"
              disabled={selectedOrderIds.length === 0 || !bulkStatusToApply}
              onClick={handleApplyBulkStatus}
              isLoading={bulkStatusMutation.isPending}
              className={`font-bold px-3 transition-all shrink-0 ${
                selectedOrderIds.length > 0 && bulkStatusToApply
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs cursor-pointer'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
            >
              Apply
            </Button>

            {!isTelecaller && (
              <div className="w-full xs:w-auto xs:min-w-[170px] sm:min-w-[210px]">
                <CustomSelect
                  value={selectedTelecallerFilter || assignVerifierId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedTelecallerFilter(val);
                    setAssignVerifierId(val);
                    setPage(1);
                  }}
                  options={telecallerOptions}
                  placeholder="All Telecallers / Assign..."
                  size="sm"
                  align="left"
                  minWidth="min-w-full sm:min-w-[210px]"
                />
              </div>
            )}

            {!isTelecaller && (
              <Button
                size="sm"
                variant="secondary"
                disabled={selectedOrderIds.length === 0}
                onClick={() => {
                  if (assignVerifierId) {
                    handleApplyBulkAssign();
                  } else {
                    handleApplyBulkVerify();
                  }
                }}
                isLoading={bulkAssignMutation.isPending || bulkVerifyMutation.isPending}
                className="bg-amber-700 hover:bg-amber-800 text-white font-bold shrink-0"
              >
                Verify
              </Button>
            )}

            <Button
              size="sm"
              variant="secondary"
              disabled={selectedOrderIds.length === 0}
              onClick={() => setBulkLabelsModalOpen(true)}
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold shrink-0"
            >
              🖨️ Labels ({selectedOrderIds.length})
            </Button>

            <Button
              size="sm"
              variant="danger"
              disabled={selectedOrderIds.length === 0}
              onClick={() => setIsBulkDeleteModalOpen(true)}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete ({selectedOrderIds.length})</span>
            </Button>
          </div>
        </div>
      </div>

      {/* 6. Auto Dispatch Notification Banner (Warehouse Only) */}
      {!isTelecaller && (
        <div className="bg-blue-50 border border-blue-200 text-blue-900 px-4 py-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-medium shadow-sm">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              <strong>{metrics.packedCount ?? 0} packed</strong> — ready to ship
            </span>
          </div>

          <Button
            size="sm"
            variant="primary"
            icon={Zap}
            isLoading={autoDispatchMutation.isPending}
            onClick={() => autoDispatchMutation.mutate()}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold w-full sm:w-auto"
          >
            Auto Dispatch
          </Button>
        </div>
      )}

      {/* 6A. Active Telecaller Filter Banner */}
      {!isTelecaller && selectedTelecallerFilter && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 px-4 py-2.5 rounded-xl flex items-center justify-between text-xs font-medium shadow-2xs">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Showing orders placed by{' '}
              <strong className="text-emerald-900 font-bold">
                {telecallers.find((t) => t._id === selectedTelecallerFilter)?.name || 'Selected Telecaller'}
              </strong>
              {' '}— <span className="font-bold font-mono text-emerald-800">{metrics.totalOrders ?? meta.total}</span> orders placed
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedTelecallerFilter('');
              setAssignVerifierId('');
              setPage(1);
            }}
            className="flex items-center gap-1 text-emerald-800 hover:text-emerald-950 font-bold text-xs bg-emerald-100/80 hover:bg-emerald-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Show All Orders</span>
          </button>
        </div>
      )}

      {/* 6B. Quick Status Filter Ribbon */}
      <div className="crm-table-wrap flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none touch-pan-x">
        {[
          { key: '', label: 'All Orders', count: metrics.totalOrders ?? meta.total },
          { key: 'NEW', label: 'New', count: metrics.newOrdersCount },
          { key: 'CONFIRMED', label: 'Confirmed', count: metrics.confirmedOrdersCount },
          { key: 'PROCESSING', label: 'Processing', count: metrics.processingCount },
          { key: 'PACKED', label: 'Packed', count: metrics.packedCount },
          { key: 'IN_TRANSIT', label: 'In Transit', count: metrics.shippedCount },
          { key: 'DELIVERED', label: 'Delivered', count: metrics.deliveredOrdersCount },
          { key: 'RTO', label: 'RTO Return', count: metrics.rtoOrdersCount },
          { key: 'CANCELLED', label: 'Cancelled', count: metrics.cancelledCount }
        ].map((pill) => {
          const isSelected = statusFilter === pill.key || (pill.key === 'IN_TRANSIT' && (statusFilter === 'DISPATCHED' || statusFilter === 'IN_TRANSIT'));
          return (
            <button
              key={pill.key || 'ALL'}
              type="button"
              onClick={() => {
                setStatusFilter(pill.key);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer flex items-center gap-1.5 select-none ${
                isSelected
                  ? 'bg-emerald-700 text-white font-bold shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200/80'
              }`}
            >
              <span>{pill.label}</span>
              {pill.count !== undefined && pill.count !== null && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {pill.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Search & Filter Bar */}
      <div className="bento-card flex flex-col gap-2.5 text-xs">
        {/* Row 1: Search Input + Apply */}
        <div className="flex items-center gap-2 w-full">
          <div className="relative flex-1 min-w-0">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') refetchOrders();
              }}
              placeholder="Search name / mobile / order #"
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:bg-white focus:border-ayur-600 transition-colors"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          </div>

          <Button
            size="sm"
            variant="primary"
            onClick={() => refetchOrders()}
            className="bg-emerald-800 hover:bg-emerald-900 text-white font-bold px-3.5 cursor-pointer shrink-0"
          >
            Apply
          </Button>
        </div>

        {/* Row 2: Date presets ribbon (scrollable, no popups) */}
        <div className="w-full overflow-x-auto scrollbar-none pb-0.5">
          <DateRangeFilter
            startDate={startDate}
            endDate={endDate}
            onChange={({ startDate: s, endDate: e }) => {
              setStartDate(s);
              setEndDate(e);
              setPage(1);
            }}
          />
        </div>

        {/* Row 3: Dropdowns Grid — NO overflow-x-auto to prevent menu clipping */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 w-full pt-1 border-t border-slate-100">
          {/* Status Filter Dropdown */}
          <div className="col-span-1 sm:w-48">
            <CustomSelect
              id="orders-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              placeholder="All Statuses"
              options={STATUS_FILTER_OPTIONS}
              className="bg-emerald-50/70 border-emerald-300 text-emerald-950 font-bold hover:border-emerald-500 shadow-2xs"
              minWidth="min-w-full sm:min-w-[180px]"
            />
          </div>

          {/* Districts Filter Dropdown */}
          <div className="col-span-1 sm:w-44">
            <CustomSelect
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setPage(1);
              }}
              placeholder="All Districts"
              searchable={districts.length > 5}
              options={[
                { value: '', label: 'All Districts' },
                ...districts.map((d) => ({ value: d, label: d })),
              ]}
              className="bg-slate-50 border-slate-200 text-slate-700 font-medium"
              minWidth="min-w-full sm:min-w-[160px]"
            />
          </div>

          {/* Telecaller Filter Dropdown (Manager / Owner) */}
          {!isTelecaller && (
            <div className="col-span-1 sm:w-52">
              <CustomSelect
                value={selectedTelecallerFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTelecallerFilter(val);
                  setAssignVerifierId(val);
                  setPage(1);
                }}
                placeholder="All Telecallers"
                options={telecallerOptions}
                className="bg-slate-50 border-slate-200 text-slate-700 font-medium"
                minWidth="min-w-full sm:min-w-[190px]"
              />
            </div>
          )}

          {/* Sort By Dropdown */}
          <div className="col-span-2 sm:w-48">
            <CustomSelect
              id="orders-sort-select"
              value={`${sortBy}-${sortOrder}`}
              icon={ArrowUpDown}
              onChange={(e) => {
                const [field, dir] = e.target.value.split('-');
                setSortBy(field);
                setSortOrder(dir);
                setPage(1);
              }}
              options={SORT_OPTIONS}
              className="bg-slate-50 border-slate-200 text-slate-700 font-medium"
              minWidth="min-w-full sm:min-w-[200px]"
            />
          </div>

          {/* Direct Export & Reset Actions */}
          <div className="col-span-2 sm:col-span-auto flex items-center gap-2 sm:ml-auto">
            <ExportButton
              onExport={handleExportOrders}
              label={selectedOrderIds.length > 0 ? `Export (${selectedOrderIds.length})` : 'Export'}
              className="flex-1 sm:flex-initial"
            />

            {(statusFilter || districtFilter || selectedTelecallerFilter || startDate || endDate || search || sortBy !== 'createdAt' || sortOrder !== 'desc') && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('');
                  setDistrictFilter('');
                  setSelectedTelecallerFilter('');
                  setAssignVerifierId('');
                  setStartDate('');
                  setEndDate('');
                  setSearch('');
                  setSortBy('createdAt');
                  setSortOrder('desc');
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1 shrink-0"
                title="Reset all search, status, telecaller, date, and sorting filters"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Floating Success / Error Notification Toast */}
      {toastMsg && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 border text-xs font-bold rounded-2xl shadow-xl transition-all duration-200 ${
            toastMsg.startsWith('⚠️')
              ? 'bg-amber-50 border-amber-300 text-amber-900 ring-2 ring-amber-500/20'
              : 'bg-emerald-50 border-emerald-300 text-emerald-900 ring-2 ring-emerald-500/20'
          }`}
        >
          {toastMsg.startsWith('⚠️') ? (
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600" />
          )}
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg('')}
            className="ml-2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 8. Orders Summary Ribbon */}
      <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1 text-xs text-slate-600 px-1 font-medium">
        <div className="flex items-center gap-2 min-w-0">
          <ShoppingBag className="w-4 h-4 text-slate-700 shrink-0" />
          <span className="font-bold text-slate-900 text-sm">Orders</span>
          <span className="truncate">
            {meta.total} total · <strong className="text-emerald-700">₹{meta.totalRevenue?.toLocaleString()}</strong> revenue
          </span>
        </div>

        <span className="text-[11px] text-slate-400 shrink-0">
          Showing page {page} of {meta.totalPages || 1}
        </span>
      </div>

      {/* 9. ORDERS LIST (CARD VIEW OR FULL VIEW) */}
      {isLoading ? (
        <div className="py-20 flex flex-col items-center justify-center text-slate-400 bg-white rounded-2xl border">
          <Loader2 className="w-8 h-8 animate-spin text-ayur-600 mb-2" />
          <p className="text-xs font-medium">Loading orders data...</p>
        </div>
      ) : orders.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 space-y-2">
          <ShoppingBag className="w-10 h-10 mx-auto text-slate-300" />
          <p className="font-bold text-slate-700 text-sm">No orders found</p>
          <p className="text-xs">Adjust your search or filter parameters to find matching orders.</p>
        </div>
      ) : (
        /* CARD VIEW: EXACT SHANTHI AYURVEDAS ORDER CARDS */
        <div className="space-y-3">
          {orders.map((order) => {
            const pat = order.patientDetails || {};
            const addr = order.deliveryAddress || {};
            const customerName = pat.patientName || order.customerId?.name || 'Customer';
            const mobile = pat.mobile || order.customerId?.mobile || addr.phone || '';
            const statusConfig = STATUS_META[order.status] || { label: order.status, bg: 'bg-slate-100 text-slate-700' };
            const isSelected = selectedOrderIds.includes(order._id);
            const itemsSummary = order.items?.map((i) => `${i.productName} x${i.quantity}`).join(', ') || 'Herbal Healthcare Kit';

            const telecallerObj = (order.telecallerId && typeof order.telecallerId === 'object') ? order.telecallerId : null;
            const telecallerIdStr = typeof order.telecallerId === 'string' ? order.telecallerId : (telecallerObj?._id || '');
            const matchedCaller = (!telecallerObj?.name && telecallerIdStr && Array.isArray(telecallers))
              ? telecallers.find((t) => String(t._id || t.id) === String(telecallerIdStr))
              : null;

            const placerName = (
              order.telecallerName ||
              telecallerObj?.name ||
              matchedCaller?.name ||
              order.assignedTo?.name ||
              order.createdBy?.name ||
              ''
            ).trim();

            const placerPhone = (
              order.telecallerPhone ||
              telecallerObj?.phone ||
              matchedCaller?.phone ||
              order.assignedTo?.phone ||
              order.createdBy?.phone ||
              ''
            ).trim();

            const isCounterSale = order.orderChannel === 'COUNTER_SALE' || order.isOfficeSale;

            return (
              <div
                key={order._id}
                onClick={(e) => {
                  if (!e.target.closest('button, a, input, select, [role="button"]')) {
                    navigate(`/orders/${order._id}`);
                  }
                }}
                className={`bg-white rounded-2xl border transition-all p-3 sm:p-4 shadow-xs space-y-2.5 cursor-pointer hover:border-emerald-400 hover:shadow-md ${
                  isSelected ? 'border-emerald-600 bg-emerald-50/10 ring-1 ring-emerald-500' : 'border-slate-200'
                }`}
                title="Click order to open details"
              >
                {/* Row 1: Checkbox, Order ID, Telecaller Badge & Timestamp */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 text-xs">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleSelectOrder(order._id)}
                      className="w-4 h-4 rounded text-ayur-600 focus:ring-ayur-500 cursor-pointer shrink-0"
                    />
                    <span className="font-mono font-bold text-slate-800 text-xs tracking-tight truncate">
                      #{order.orderNumber}
                    </span>
                    {placerName ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-black bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs">
                        <Headphones className="w-3 h-3 text-purple-700 shrink-0" />
                        <span className="text-[9.5px] uppercase font-bold text-purple-600">TC:</span>
                        <span className="truncate max-w-[120px] sm:max-w-[200px]">{placerName}</span>
                      </span>
                    ) : isCounterSale ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs">
                        🏪 Office Sale
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
                    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span>
                      {new Date(order.createdAt).toLocaleDateString('en-GB', {
                        day: 'numeric',
                        month: 'short'
                      })}
                      , {new Date(order.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </div>

                {/* Row 2: Customer Info (Left) & Price, Badges (Right) */}
                <div className="flex items-start justify-between gap-2 pt-0.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerForProfile({
                          id: order.customerId?._id || order.customerId,
                          phone: mobile,
                          name: customerName
                        })}
                        className="font-black text-slate-900 hover:text-emerald-700 hover:underline text-sm sm:text-base truncate text-left cursor-pointer transition-colors"
                        title="View Customer Profile & All Past Orders"
                      >
                        {customerName}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerForProfile({
                          id: order.customerId?._id || order.customerId,
                          phone: mobile,
                          name: customerName
                        })}
                        className="p-1 rounded text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors shrink-0"
                        title="Customer Profile & Order History"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-xs">
                      <span className="font-mono text-slate-600 font-medium shrink-0">{mobile}</span>
                      {mobile && (
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={`tel:${mobile}`}
                            className="p-1 text-slate-400 hover:text-emerald-700 hover:bg-slate-100 rounded transition-colors"
                            title="Call"
                          >
                            <Phone className="w-3 h-3" />
                          </a>
                          <a
                            href={`https://wa.me/91${mobile.replace(/[^0-9]/g, '').slice(-10)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded transition-colors"
                            title="WhatsApp"
                          >
                            <MessageSquare className="w-3 h-3 text-emerald-600" />
                          </a>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex flex-col items-end">
                    {order.paymentMethod === 'COD' ? (
                      <>
                        <div className="text-[11px] sm:text-xs font-semibold text-slate-500 font-mono tracking-tight">
                          Gross: ₹{(order.subtotal || order.grandTotal || 0).toLocaleString()}
                        </div>
                        {order.shippingCharge > 0 && (
                          <div className="text-[9.5px] text-slate-400 font-mono">
                            + Ship: ₹{order.shippingCharge.toLocaleString()}
                          </div>
                        )}
                        {order.advanceAmount > 0 && (
                          <div className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-0.5">
                            Adv: -₹{order.advanceAmount.toLocaleString()}
                            {order.advanceUtr ? ` • UTR: ${order.advanceUtr}` : ''}
                          </div>
                        )}
                        <div className="text-xs sm:text-sm font-black font-mono bg-amber-100 text-amber-950 px-2.5 py-1 rounded-lg border-2 border-amber-400 mt-1 shadow-2xs flex items-center justify-end gap-1">
                          <span>💵 COD:</span>
                          <strong className="text-sm sm:text-base font-black text-amber-900">
                            ₹{getEffectiveCodAmount(order).toLocaleString()}
                          </strong>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-base sm:text-lg font-black text-slate-900 font-mono tracking-tight">
                          ₹{order.grandTotal?.toLocaleString()}
                        </div>
                        {order.subtotal && order.subtotal !== order.grandTotal && (
                          <div className="text-[10px] text-slate-400 font-mono">
                            Gross: ₹{order.subtotal.toLocaleString()}
                          </div>
                        )}
                        <div className="text-[9.5px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 mt-0.5">
                          ✓ PAID ONLINE
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-end gap-1 mt-1 flex-wrap">
                      {order.courierName && (
                        <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border whitespace-nowrap ${
                          order.courierName.includes('Professional')
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : (/india post|post/i.test(order.courierName)
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200')
                        }`}>
                          {order.courierName.includes('Professional')
                            ? '⚡ TPC'
                            : (/india post|post/i.test(order.courierName)
                                ? '📮 Post'
                                : `🚚 ${order.courierName}`)}
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${statusConfig.bg}`}>
                        {statusConfig.label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 uppercase whitespace-nowrap">
                        {order.paymentMethod}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 3: Items, Colorful Address & Placer Info */}
                {(() => {
                  const isTamilNadu = (addr.state || '').toLowerCase().includes('tamil');
                  const itemLabel = isTamilNadu ? 'பொருட்கள்' : 'Items';
                  const addressLabel = isTamilNadu ? 'முகவரி' : 'Address';
                  const bookedLabel = isTamilNadu ? 'ஆர்டர் பதிவு' : 'Booked by';

                  const streetPart = [addr.street, addr.landmark].filter(Boolean).join(', ');
                  const areaPart = [addr.village, addr.taluk].filter(Boolean).join(', ');
                  const cityPart = addr.city || '';
                  const districtPart = addr.district || '';
                  const statePart = addr.state || '';
                  const pincodeVal = addr.pincode || '';

                  // Build complete address
                  const addressMain = [streetPart, areaPart, cityPart, districtPart, statePart].filter(Boolean).join(', ');

                  return (
                    <div className="space-y-1.5 text-xs">
                      {/* 1. Items Strip */}
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-50/80 border border-emerald-200/90 min-w-0 shadow-2xs">
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-emerald-600 text-white shadow-2xs shrink-0">
                          <ShoppingBag className="w-3 h-3" />
                        </span>
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 shrink-0">
                          {itemLabel}:
                        </span>
                        <span className="font-bold text-emerald-950 truncate text-xs">
                          {itemsSummary}
                        </span>
                      </div>

                      {/* 2. Colorful Address Box */}
                      <div className="p-2.5 rounded-xl bg-gradient-to-r from-blue-50/90 via-sky-50/80 to-indigo-50/70 border border-blue-200 text-slate-800 shadow-2xs">
                        <div className="flex items-start gap-2 min-w-0">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-blue-600 text-white shadow-2xs shrink-0 mt-0.5">
                            <MapPin className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0 flex-1 leading-snug">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white font-black text-[9.5px] uppercase tracking-wider shadow-2xs shrink-0">
                                {addressLabel}
                              </span>
                              <span className="font-semibold text-slate-800 text-[11.5px] break-words">
                                {addressMain || 'Direct Walk-in / Office Counter'}
                              </span>
                              {pincodeVal && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded font-mono font-black text-[10.5px] bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs shrink-0">
                                  📮 {pincodeVal}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* 3. Who Placed Order (Telecaller) Strip */}
                      {placerName ? (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-purple-50 via-fuchsia-50/40 to-indigo-50 border border-purple-200/90 text-purple-900 shadow-2xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-purple-600 text-white shadow-2xs shrink-0">
                              <Headphones className="w-3 h-3" />
                            </span>
                            <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 shrink-0">
                              {bookedLabel}:
                            </span>
                            <span className="font-black text-purple-950 text-xs truncate">
                              {placerName}
                            </span>
                            {placerPhone && (
                              <span className="text-purple-700 font-mono text-[11px] font-bold hidden xs:inline">
                                ({placerPhone})
                              </span>
                            )}
                          </div>
                          <span className="text-[9.5px] font-black px-2 py-0.5 rounded-full bg-purple-200/80 text-purple-900 uppercase tracking-wider border border-purple-300 shrink-0">
                            Telecaller
                          </span>
                        </div>
                      ) : isCounterSale ? (
                        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 shadow-2xs">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-amber-600 text-white shadow-2xs shrink-0">
                            🏪
                          </span>
                          <span className="text-[10px] font-black uppercase tracking-wide text-amber-800 shrink-0">
                            Channel:
                          </span>
                          <span className="font-black text-amber-950 text-xs">
                            Office Walk-in / Counter Sale
                          </span>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}

                {/* Row 4: Tracking, Inline Status Changer & Quick Actions */}
                <div className="pt-2 border-t border-slate-100 flex flex-col xs:flex-row items-stretch xs:items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    {order.trackingNumber && (
                      <span className="px-1.5 py-1 rounded bg-amber-50 text-amber-800 font-mono text-[10px] border border-amber-200 shrink-0 flex items-center gap-1">
                        <span>{order.courierName?.includes('Professional') ? '⚡' : (/post/i.test(order.courierName || '') ? '📮' : '🚚')}</span>
                        <span className="truncate max-w-[85px] sm:max-w-none">{order.trackingNumber}</span>
                      </span>
                    )}
                    <div className="flex-1 min-w-0">
                      <CustomSelect
                        value={order.status}
                        disabled={singleTransitionMutation.isPending}
                        onChange={(e) => {
                          const newStatus = e.target.value;
                          if (!newStatus || newStatus === order.status) return;
                          const postDispatchStates = ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO'];
                          const isTPC = (order.courierName || '').toLowerCase().includes('professional') || (order.courierName || '').toLowerCase().includes('tpc');
                          const hasOrderAwb = Boolean(order.trackingNumber && order.trackingNumber.trim() !== '' && order.trackingNumber.toUpperCase() !== 'PENDING');
                          if (postDispatchStates.includes(newStatus) && isTPC && !hasOrderAwb) {
                            showToast(`⚠️ Cannot transition order #${order.orderNumber} to ${newStatus} without generating an AWB number for TPC. Please generate an AWB first.`);
                            return;
                          }
                          setDispatchTrackingInput(order.trackingNumber || '');
                          setStatusChangeConfirm({
                            orderId: order._id,
                            newStatus,
                            orderNumber: order.orderNumber,
                            currentStatus: order.status,
                            courierName: order.courierName || 'India Post',
                            existingTracking: order.trackingNumber || '',
                            forceRevert: Boolean(isOwner || isManager || isDistributor)
                          });
                        }}
                        size="xs"
                        align="left"
                        placement="auto"
                        minWidth="w-full min-w-0 sm:min-w-[150px]"
                        className="border-slate-200 hover:border-emerald-400 bg-white font-semibold text-[11px] shadow-2xs"
                        options={ALL_STATUS_OPTIONS}
                      />
                    </div>
                  </div>

                  {/* Quick Action Buttons */}
                  <div className="flex items-center justify-end gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedOrderForInvoice(order)}
                      title="Tax Invoice"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      🧾
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedOrderForLabel(order)}
                      title="Shipping Label"
                      className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      🏷️
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEditOrder(order)}
                      title="Edit Order"
                      className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors flex items-center cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate(`/orders/${order._id}`)}
                      title="View Details"
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>

                    {(isOwner || isManager) && (
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDelete(order)}
                        title="Delete Order"
                        className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 10. Pagination */}
      <Pagination
        currentPage={page}
        totalPages={meta.totalPages}
        totalItems={meta.total}
        itemsPerPage={15}
        onPageChange={setPage}
      />
    </>
  )}

      {/* MODALS */}
      {/* 1. Create Order Modal */}
      {createModalOpen && (
        <OrderCreateModal
          isOpen={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
          telecallerId={callerId}
        />
      )}

      {/* 2. Excel Import Modal */}
      {excelImportOpen && (
        <ExcelImportModal
          isOpen={excelImportOpen}
          onClose={() => setExcelImportOpen(false)}
          onImportSuccess={() => {
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            refetchOrders();
            refetchMetrics();
            showToast('✓ Excel orders imported successfully!');
          }}
          telecallers={telecallers}
        />
      )}

      {/* 3. Excel / Manifest Export Modal */}
      {excelExportOpen && (
        <ExcelExportModal
          isOpen={excelExportOpen}
          onClose={() => setExcelExportOpen(false)}
          orders={orders}
          selectedOrders={orders.filter((o) => selectedOrderIds.includes(o._id))}
          filterStatus={statusFilter}
          filterDistrict={districtFilter}
        />
      )}

      {/* 4. Barcode Scan Station Modal */}
      {scanStationOpen && (
        <BarcodeScanStationModal
          isOpen={scanStationOpen}
          onClose={() => setScanStationOpen(false)}
          onOrderUpdated={() => {
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            refetchOrders();
            refetchMetrics();
          }}
        />
      )}

      {/* 5. India Post Module Modal */}
      {indiaPostModalOpen && (
        <IndiaPostModuleModal
          isOpen={indiaPostModalOpen}
          onClose={() => setIndiaPostModalOpen(false)}
          orders={orders}
        />
      )}

      {/* 6. Bulk Shipping Labels Modal */}
      {bulkLabelsModalOpen && (
        <BulkShippingLabelsModal
          isOpen={bulkLabelsModalOpen}
          onClose={() => setBulkLabelsModalOpen(false)}
          orders={orders.filter((o) => selectedOrderIds.includes(o._id))}
        />
      )}

      {/* 7. Single Order Tax Invoice */}
      {selectedOrderForInvoice && (
        <PrintableInvoiceModal
          isOpen={Boolean(selectedOrderForInvoice)}
          onClose={() => setSelectedOrderForInvoice(null)}
          order={selectedOrderForInvoice}
        />
      )}

      {/* 8. Single Order Shipping Label */}
      {selectedOrderForLabel && (
        <PrintableShippingLabelModal
          isOpen={Boolean(selectedOrderForLabel)}
          onClose={() => setSelectedOrderForLabel(null)}
          order={selectedOrderForLabel}
        />
      )}

      {/* 8B. Status Change Confirmation Dialog */}
      {statusChangeConfirm && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base leading-tight">Change Order Status?</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">#{statusChangeConfirm.orderNumber}</p>
              </div>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 space-y-2 border border-slate-200">
              <p className="text-xs text-slate-600 leading-relaxed">
                Do you want to change order status to
              </p>
              <p className="text-sm font-black text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-center tracking-wide">
                {STATUS_META[statusChangeConfirm.newStatus]?.label || statusChangeConfirm.newStatus}
              </p>
              <p className="text-[11px] text-slate-400 text-center">
                from <span className="font-bold text-slate-600">{STATUS_META[statusChangeConfirm.currentStatus]?.label || statusChangeConfirm.currentStatus}</span>
              </p>
              {statusChangeConfirm.newStatus === 'CONFIRMED' && (
                <div className="flex items-center gap-1.5 p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/60 text-emerald-800 text-[11px] font-medium">
                  <span>💬</span>
                  <span>Customer will automatically receive a WhatsApp confirmation.</span>
                </div>
              )}
              {statusChangeConfirm.newStatus === 'DISPATCHED' && (
                <div className="space-y-1.5 p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-xs">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-700">Courier Partner:</span>
                    <span className="font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300">
                      📮 {statusChangeConfirm.courierName || 'India Post'}
                    </span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Tracking Number / Barcode (Scan or Type):
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. EK452095441IN or scan sticker"
                      value={dispatchTrackingInput}
                      onChange={(e) => setDispatchTrackingInput(e.target.value.toUpperCase())}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStatusChangeConfirm(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  singleTransitionMutation.mutate({
                    orderId: statusChangeConfirm.orderId,
                    status: statusChangeConfirm.newStatus,
                    trackingNumber: dispatchTrackingInput.trim() || statusChangeConfirm.existingTracking || undefined,
                    courierName: statusChangeConfirm.courierName || 'India Post',
                    forceRevert: statusChangeConfirm.forceRevert
                  });
                  setStatusChangeConfirm(null);
                }}
                className="px-5 py-2 text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer shadow-sm"
              >
                ✓ Yes, Change Status
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. Delete Confirmation Modal */}
      {selectedOrderForDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl border">
            <div className="flex items-center gap-3 text-red-600">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Order Confirmation</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete Order #{selectedOrderForDelete.orderNumber}? Reserved stock will be
              automatically released back to branch inventory.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button size="sm" variant="secondary" onClick={() => setSelectedOrderForDelete(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={deleteMutation.isPending}
                onClick={() => deleteMutation.mutate(selectedOrderForDelete._id)}
                className="bg-red-600 hover:bg-red-700 text-white font-bold"
              >
                Delete Order
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 9b. Bulk Delete Confirmation Modal */}
      {isBulkDeleteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl border">
            <div className="flex items-center gap-3 text-rose-600">
              <AlertTriangle className="w-6 h-6" />
              <h3 className="font-bold text-slate-900 text-sm">Delete Selected Orders</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete <strong className="text-slate-900">{selectedOrderIds.length}</strong> selected orders? Reserved inventory items will be automatically returned to branch stock.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkDeleteMutation.isPending}
                onClick={() => setIsBulkDeleteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={bulkDeleteMutation.isPending}
                onClick={() => bulkDeleteMutation.mutate(selectedOrderIds)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Delete {selectedOrderIds.length} Orders
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 10. Edit Order Modal */}
      {selectedOrderForEdit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-sm">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Edit Order #{selectedOrderForEdit.orderNumber}
                  </h3>
                  <p className="text-[11px] text-slate-400">Update patient, shipping address & payment details</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderForEdit(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form Content */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Patient Details */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">1. Patient Information</h4>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Patient Name *</label>
                    <input
                      type="text"
                      required
                      value={editFormData.patientName}
                      onChange={(e) => setEditFormData({ ...editFormData, patientName: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-ayur-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Mobile (10 digits) *</label>
                    <input
                      type="tel"
                      required
                      value={editFormData.mobile}
                      onChange={(e) => setEditFormData({ ...editFormData, mobile: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:outline-none focus:ring-1 focus:ring-ayur-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Alternate Phone</label>
                    <input
                      type="tel"
                      value={editFormData.alternateMobile}
                      onChange={(e) => setEditFormData({ ...editFormData, alternateMobile: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:outline-none focus:ring-1 focus:ring-ayur-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Father / Caretaker Name</label>
                    <input
                      type="text"
                      value={editFormData.fatherName}
                      onChange={(e) => setEditFormData({ ...editFormData, fatherName: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-ayur-600"
                    />
                  </div>
                </div>
              </div>

              {/* Delivery Address */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">2. Delivery Address</h4>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-slate-600 font-semibold mb-1">Street / House Address</label>
                    <input
                      type="text"
                      value={editFormData.street}
                      onChange={(e) => setEditFormData({ ...editFormData, street: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-ayur-600"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Landmark</label>
                    <input
                      type="text"
                      value={editFormData.landmark}
                      onChange={(e) => setEditFormData({ ...editFormData, landmark: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">City / Town</label>
                    <select
                      value={editFormData.city}
                      onChange={(e) => setEditFormData({ ...editFormData, city: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="Hosur">Hosur</option>
                      <option value="Krishnagiri">Krishnagiri</option>
                      <option value="Dharmapuri">Dharmapuri</option>
                      <option value="Salem">Salem</option>
                      <option value="Coimbatore">Coimbatore</option>
                      <option value="Erode">Erode</option>
                      <option value="Tirupur">Tirupur</option>
                      <option value="Chennai">Chennai</option>
                      <option value="Vellore">Vellore</option>
                      <option value="Bengaluru">Bengaluru</option>
                      <option value="Tirunelveli">Tirunelveli</option>
                      <option value="Madurai">Madurai</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">District</label>
                    <input
                      type="text"
                      value={editFormData.district}
                      onChange={(e) => setEditFormData({ ...editFormData, district: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">State</label>
                    <select
                      value={editFormData.state}
                      onChange={(e) => setEditFormData({ ...editFormData, state: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                    >
                      <option value="Tamil Nadu">Tamil Nadu</option>
                      <option value="Pondicherry">Pondicherry (Puducherry)</option>
                      <option value="Karnataka">Karnataka</option>
                      <option value="Kerala">Kerala</option>
                      <option value="Andhra Pradesh">Andhra Pradesh</option>
                      <option value="Telangana">Telangana</option>
                      <option value="Maharashtra">Maharashtra</option>
                      <option value="Delhi">Delhi</option>
                      <option value="Gujarat">Gujarat</option>
                      <option value="Rajasthan">Rajasthan</option>
                      <option value="Uttar Pradesh">Uttar Pradesh</option>
                      <option value="West Bengal">West Bengal</option>
                      <option value="Madhya Pradesh">Madhya Pradesh</option>
                      <option value="Odisha">Odisha</option>
                      <option value="Punjab">Punjab</option>
                      <option value="Haryana">Haryana</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Pincode</label>
                    <input
                      type="text"
                      value={editFormData.pincode}
                      onChange={(e) => setEditFormData({ ...editFormData, pincode: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Order Status & Tracking */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">3. Status & Logistics</h4>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Order Status</label>
                    <select
                      value={editFormData.status}
                      onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      <option value="NEW">New</option>
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="PROCESSING">Processing</option>
                      <option value="PACKED">Packed</option>
                      <option value="READY_FOR_DISPATCH">Ready to Dispatch</option>
                      <option value="DISPATCHED">Shipped / Dispatched</option>
                      <option value="DELIVERED">Delivered</option>
                      <option value="RTO">RTO</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Courier / Service</label>
                    <select
                      value={editFormData.courierName}
                      onChange={(e) => {
                        const val = e.target.value;
                        const isTPC = /professional/i.test(val);
                        setEditFormData({
                          ...editFormData,
                          courierName: val,
                          ...(isTPC && editFormData.paymentMethod === 'COD' ? { paymentMethod: 'ONLINE' } : {})
                        });
                      }}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      <option value="India Post">India Post (Speed Post)</option>
                      <option value="The Professional Courier">The Professional Courier (TPC)</option>
                      <option value="ST Courier">ST Courier</option>
                      <option value="DTDC">DTDC</option>
                      <option value="Trackon">Trackon</option>
                      <option value="BlueDart">BlueDart</option>
                      <option value="Delhivery">Delhivery</option>
                      <option value="Ekart">Ekart Logistics</option>
                      <option value="Xpressbees">Xpressbees</option>
                      <option value="Shadowfax">Shadowfax</option>
                      <option value="Other">Other</option>
                      {editFormData.courierName && !['India Post', 'The Professional Courier', 'ST Courier', 'DTDC', 'Trackon', 'BlueDart', 'Delhivery', 'Ekart', 'Xpressbees', 'Shadowfax', 'Other'].includes(editFormData.courierName) && (
                        <option value={editFormData.courierName}>{editFormData.courierName}</option>
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* Payment Details & Total */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h4 className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">4. Payment Details</h4>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Payment Method</label>
                    <select
                      value={editFormData.paymentMethod}
                      onChange={(e) => setEditFormData({ ...editFormData, paymentMethod: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      {!/professional/i.test(editFormData.courierName || '') && <option value="COD">COD</option>}
                      <option value="ONLINE">Online</option>
                      <option value="UPI">UPI</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Payment Status</label>
                    <select
                      value={editFormData.paymentStatus}
                      onChange={(e) => setEditFormData({ ...editFormData, paymentStatus: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      <option value="COD_PENDING">COD Pending</option>
                      <option value="PENDING">Pending</option>
                      <option value="PAID">Paid</option>
                      <option value="FAILED">Failed</option>
                      <option value="REFUNDED">Refunded</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 font-semibold mb-1">Grand Total (₹)</label>
                    <input
                      type="number"
                      value={editFormData.grandTotal}
                      onChange={(e) => setEditFormData({ ...editFormData, grandTotal: e.target.value })}
                      className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold"
                    />
                  </div>
                </div>
              </div>

              {/* Notes */}
              <div className="pt-2 border-t border-slate-100">
                <label className="block text-slate-600 font-semibold mb-1">Order Notes / Instructions</label>
                <textarea
                  rows={2}
                  value={editFormData.notes}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  placeholder="Specific dosage instructions, customer remarks..."
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs"
                />
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-slate-50/50 rounded-b-2xl">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setSelectedOrderForEdit(null)}
                disabled={updateOrderMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                isLoading={updateOrderMutation.isPending}
                onClick={() => {
                  if (!editFormData.patientName || !editFormData.mobile) {
                    alert('Please enter Patient Name and Mobile');
                    return;
                  }
                  updateOrderMutation.mutate({
                    orderId: selectedOrderForEdit._id,
                    payload: editFormData
                  });
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold"
              >
                Save Order Changes
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Profile Modal with complete order history & 15-day reorder alert */}
      {selectedCustomerForProfile && (
        <CustomerProfileModal
          isOpen={Boolean(selectedCustomerForProfile)}
          onClose={() => setSelectedCustomerForProfile(null)}
          customerId={selectedCustomerForProfile.id || selectedCustomerForProfile._id}
          customerPhone={selectedCustomerForProfile.phone || selectedCustomerForProfile.mobile}
          initialData={selectedCustomerForProfile}
          onOrderCreated={() => {
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            refetchOrders();
            refetchMetrics();
          }}
        />
      )}
    </div>
  );
}

export default OrderListPage;
