import { httpClient } from './http';
import type { Bill, BillActions, BillPrint } from '../components/bills/billsModel';
import type { EventActivity } from '../types/domain';

/** Bills for the owner and the restaurant manager (the API's modules/bill). */
const at = (bill: Bill) => `/bills/${bill.uid}`;

export const billService = {
  async list() {
    const { data } = await httpClient.get<{ bills: Bill[]; restaurants: { id: string; name: string }[] }>('/bills');
    return data;
  },
};

export const billActions: BillActions = {
  addPayment: (bill, amountCents) => httpClient.post(`${at(bill)}/payments`, { amountCents }),
  removePayment: (bill, paymentId) => httpClient.delete(`${at(bill)}/payments/${paymentId}`),
  addAdjustment: (bill, amountCents, comment) => httpClient.post(`${at(bill)}/adjustments`, { amountCents, comment }),
  setDeadline: (bill, debtDeadline) => httpClient.put(`${at(bill)}/deadline`, { debtDeadline }),
  close: (bill) => httpClient.post(`${at(bill)}/close`, {}),
  activity: async (bill) => (await httpClient.get<EventActivity[]>(`${at(bill)}/activity`)).data,
  printData: async (bill) => (await httpClient.get<BillPrint>(`${at(bill)}/print`)).data,
};
