import type { Customer, Order } from '../types';

export function restockOnDelete(order: Pick<Order, 'status' | 'quantity' | 'productId'>) {
  return order.productId && (order.status === 'pending' || order.status === 'confirmed')
    ? Math.max(0, order.quantity) : 0;
}

export function removeCustomerPurchase(customer: Pick<Customer, 'totalOrders' | 'totalSpent'>, amount: number) {
  return { totalOrders: Math.max(0, customer.totalOrders - 1), totalSpent: Math.max(0, customer.totalSpent - amount) };
}
