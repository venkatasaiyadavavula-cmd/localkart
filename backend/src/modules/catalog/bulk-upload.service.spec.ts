import * as XLSX from 'xlsx';
import { BulkUploadService } from './bulk-upload.service';

function spreadsheet(rows: unknown[][]): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Products');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

const file = (buffer: Buffer) => ({ originalname: 'products.xlsx', mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer } as Express.Multer.File);

describe('BulkUploadService seller errors', () => {
  const shopRepo = { findOne: jest.fn().mockResolvedValue({ id: 'shop-1' }) };
  const catalog = { getSellerProductLimit: jest.fn().mockResolvedValue({ remaining: 10 }) };
  const service = new BulkUploadService({} as never, shopRepo as never, {} as never, catalog as never);

  it('distinguishes a missing file from an empty file', async () => {
    await expect(service.processUpload('seller', undefined as never)).rejects.toMatchObject({ status: 400, message: 'No spreadsheet provided. Choose an Excel file.' });
    await expect(service.processUpload('seller', file(Buffer.alloc(0)))).rejects.toMatchObject({ status: 400, message: 'The selected spreadsheet is empty. Choose another file.' });
  });

  it('rejects a spreadsheet with headers but no product rows', async () => {
    await expect(service.processUpload('seller', file(spreadsheet([['name', 'price', 'category']])))).rejects.toMatchObject({ status: 400, message: 'The spreadsheet is empty. Add at least one product row.' });
  });
});
