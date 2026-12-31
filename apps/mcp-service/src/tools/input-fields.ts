import { z } from 'zod';
import { DEFAULT_PAGE_SIZE } from '../constants.js';

// Inputs that several tools share. The checks stay light on purpose: the
// services enforce ShopFlow's limits, so the two can never disagree.

export const productIdField = z.uuid().describe('The product ID, from search_products');

export const orderIdField = z
  .uuid()
  .describe('The order ID, from list_my_orders or from create_order');

export const quantityField = z.int().positive();

export const pageFields = {
  page: z.int().positive().default(1).describe('Which page of the results, from 1'),
  limit: z
    .int()
    .positive()
    .default(DEFAULT_PAGE_SIZE)
    .describe('Results per page, at most 100. Keep it small unless the user wants them all.'),
};
