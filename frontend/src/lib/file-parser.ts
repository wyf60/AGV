/**
 * Extracts text content from uploaded files (supports .txt, .md, .pdf, .doc, .docx)
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  let text: string;
  switch (ext) {
    case 'txt':
    case 'md':
      text = await readAsText(file);
      break;
    case 'pdf':
      text = await extractFromPDF(file);
      break;
    case 'doc':
    case 'docx':
      text = await extractFromDoc(file);
      break;
    default:
      text = await readAsText(file);
  }

  return normalizeCJK(text);
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string || '');
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsText(file);
  });
}

async function extractFromPDF(file: File): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist');

    // Use bundler-resolved URL for the worker (fully local, no CDN)
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

    const textParts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items
        .map((item: any) => item.str)
        .join('');
      textParts.push(pageText);
    }

    return textParts.join('\n\n');
  } catch (err: any) {
    throw new Error(`PDF解析失败: ${err.message || '格式不支持'}`);
  }
}

async function extractFromDoc(file: File): Promise<string> {
  // For .docx files, extract text from the XML content
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (ext === 'docx') {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(arrayBuffer);
      const docXml = await zip.file('word/document.xml')?.async('text');

      if (!docXml) throw new Error('无法读取 docx 内容');

      // Strip XML tags and extract text
      const text = docXml
        .replace(/<w:p[^>]*>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      return text;
    } catch (err: any) {
      throw new Error(`DOCX解析失败: ${err.message}`);
    }
  }

  // .doc (legacy binary format) - fallback to text attempt
  const text = await readAsText(file);
  if (text && !text.includes('\x00'.repeat(5))) {
    return text;
  }
  throw new Error('.doc 格式暂不支持，请转换为 .docx 或 .txt 后重新上传');
}

/**
 * Normalize CJK Compatibility Ideographs / Kangxi Radicals to standard Unicode characters.
 * PDF extractors often produce these variant code points instead of normal hanzi.
 */
function normalizeCJK(text: string): string {
  // NFKC normalization converts CJK Compatibility characters to their standard equivalents
  return text.normalize('NFKC');
}
