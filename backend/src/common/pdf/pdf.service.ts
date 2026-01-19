import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import puppeteer from 'puppeteer-core';

export interface PdfRenderOptions {
  headerTemplate?: string;
  footerTemplate?: string;
  margin?: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
}

@Injectable()
export class PdfService {
  async renderHtml(html: string, options: PdfRenderOptions = {}): Promise<Buffer> {
    const executablePath = this.resolveExecutablePath();
    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'networkidle0' });
      await page.emulateMediaType('print');
      const displayHeaderFooter = Boolean(options.headerTemplate || options.footerTemplate);
      const buffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter,
        headerTemplate: options.headerTemplate ?? '<div></div>',
        footerTemplate: options.footerTemplate ?? '',
        margin: options.margin,
      });
      await page.close();
      return buffer;
    } finally {
      await browser.close();
    }
  }

  private resolveExecutablePath(): string {
    const candidates = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ].filter(Boolean) as string[];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }

    throw new Error('Chromium introuvable pour generer le PDF.');
  }
}
