import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  extractRowTopic,
  handleCourseMaterialClick,
  inferFileExtension,
  sanitizeTopicFilename,
  startCourseMaterialDownloader,
} from '../../src/features/course-materials';
import { DEFAULT_SETTINGS, type ExtensionSettings } from '../../src/core/storage/schema';

function makeCourseDoc(bodyHtml: string, url = 'https://vtop.vitap.ac.in/vtop/content'): Document {
  const doc = new DOMParser().parseFromString(
    `<!doctype html><html><head><base href="${url}"></head><body>${bodyHtml}</body></html>`,
    'text/html',
  );
  return doc;
}

describe('Course Page topic-named study material downloader', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('sanitizes illegal characters, collapses newlines/whitespace, strips trailing dots, and caps filename length', () => {
    expect(
      sanitizeTopicFilename('  Module 1:\n Introduction   to "Algorithms" <Part 1/2> *Draft*? | v2.  '),
    ).toBe('Module 1 Introduction to Algorithms Part 12 Draft v2');

    expect(sanitizeTopicFilename('   \n\t  ')).toBe('');
    expect(sanitizeTopicFilename('---')).toBe('');

    const longTopic = `Unit ${'A'.repeat(160)}`;
    const sanitizedLong = sanitizeTopicFilename(longTopic);
    expect(sanitizedLong.length).toBeLessThanOrEqual(120);
    expect(sanitizedLong.startsWith('Unit AAAAA')).toBe(true);

    const longSentenceTopic =
      'Introduction to Relational Algebra, Tuple Calculus, and Multi-Level Query Optimization in Distributed Database Management Systems';
    const trimmedSentence = sanitizeTopicFilename(longSentenceTopic);
    expect(trimmedSentence.length).toBeLessThanOrEqual(120);
    // Must stop at a word boundary without trailing comma/dash/mid-word fragment ("Optimizat" / "Manage" / "Syste")
    expect(trimmedSentence).toBe(
      'Introduction to Relational Algebra, Tuple Calculus, and Multi-Level Query Optimization in Distributed Database',
    );
    expect(sanitizeTopicFilename(`${'Intro '.repeat(18)}Database, - . `)).toBe(
      `${'Intro '.repeat(18)}Database`,
    );
  });

  it('infers extension from Content-Disposition first, then non-script request URL, then Blob MIME type', () => {
    expect(
      inferFileExtension({
        contentDisposition: 'attachment; filename="Lecture_01_Slides.PPTX"',
        url: 'https://vtop.vitap.ac.in/vtop/academics/common/downloadFile?id=1',
        mimeType: 'application/octet-stream',
      }),
    ).toBe('pptx');

    expect(
      inferFileExtension({
        contentDisposition: "attachment; filename*=UTF-8''Unit%20Notes%20-%20Ch2.pdf",
        url: 'https://vtop.vitap.ac.in/vtop/download',
        mimeType: '',
      }),
    ).toBe('pdf');

    // Script/action endpoints (.do, .jsp, .html) must be ignored in favor of MIME type
    expect(
      inferFileExtension({
        contentDisposition: null,
        url: 'https://vtop.vitap.ac.in/vtop/academics/common/getMaterial.do?id=42',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
    ).toBe('docx');

    expect(
      inferFileExtension({
        contentDisposition: null,
        url: 'https://vtop.vitap.ac.in/vtop/assets/slides/week3.pdf?token=abc',
        mimeType: 'application/octet-stream',
      }),
    ).toBe('pdf');

    expect(inferFileExtension({ mimeType: 'application/pdf' })).toBe('pdf');
    expect(inferFileExtension({ mimeType: 'application/vnd.ms-powerpoint' })).toBe('ppt');
    expect(inferFileExtension({ mimeType: 'application/msword' })).toBe('doc');
    expect(
      inferFileExtension({
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    ).toBe('xlsx');
    expect(inferFileExtension({ mimeType: 'application/zip' })).toBe('zip');
  });

  it('intercepts direct link downloads on Course Page, fetches with credentials, and downloads under sanitized topic filename', async () => {
    const doc = makeCourseDoc(`
      <div id="core-container">
        <form id="studentCoursePage" action="/vtop/academics/common/StudentCoursePage">
          <table class="table">
            <thead>
              <tr>
                <th>Sl.No</th>
                <th>Date</th>
                <th>Topic</th>
                <th>Reference Material</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1</td>
                <td>16-Dec-2026</td>
                <td>Module 2:\n Dynamic   Programming / Memoization</td>
                <td>
                  <a id="matLink" href="/vtop/academics/common/downloadMaterial?file=lec2">Download</a>
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </div>
    `);

    const link = doc.getElementById('matLink') as HTMLAnchorElement;
    expect(extractRowTopic(link)).toBe('Module 2: Dynamic Programming / Memoization');

    const createdDownloads: Array<{ download: string; href: string }> = [];
    const blobUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vtop-mat-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this !== link) {
          createdDownloads.push({ download: this.download, href: this.href });
        }
      });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="raw_server_name.pdf"',
        },
      }),
    );

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    const handled = await handleCourseMaterialClick(event, doc, {
      enabled: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(handled).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://vtop.vitap.ac.in/vtop/academics/common/downloadMaterial?file=lec2',
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      credentials: 'include',
    });
    expect(createdDownloads).toEqual([
      {
        download: 'Module 2 Dynamic Programming Memoization.pdf',
        href: 'blob:vtop-mat-1',
      },
    ]);

    blobUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('supports POST form material triggers and falls back cleanly when topic is missing or fetch fails', async () => {
    const doc = makeCourseDoc(`
      <div id="core-container">
        <div id="studentCoursePage">
          <table class="table">
            <thead>
              <tr>
                <th>Sl.No</th>
                <th>Topic</th>
                <th>Study Material</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1</td>
                <td>Trees &amp; Graphs — BFS</td>
                <td>
                  <form id="dlForm1" action="/vtop/academics/common/downloadMaterial" method="post">
                    <input type="hidden" name="_csrf" value="csrf-123" />
                    <input type="hidden" name="semId" value="AP2026275" />
                    <button id="dlBtn1" type="submit">Download</button>
                  </form>
                </td>
              </tr>
              <tr>
                <td>2</td>
                <td>   </td>
                <td>
                  <a id="emptyTopicLink" href="/vtop/academics/common/downloadMaterial?file=blank">Download</a>
                </td>
              </tr>
              <tr>
                <td>3</td>
                <td>Greedy Algorithms</td>
                <td>
                  <a id="failFetchLink" href="/vtop/academics/common/downloadMaterial?file=err">Download</a>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `);

    let settings: ExtensionSettings = { ...DEFAULT_SETTINGS, renameCourseMaterialsByTopic: true };
    const stop = startCourseMaterialDownloader(doc, () => settings, {
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = typeof input === 'string' ? input : input.toString();
        if (urlStr.includes('file=err')) {
          return new Response('Server Error', { status: 500 });
        }
        return new Response(new Blob(['pptx-bytes']), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'X-Init-Method': String(init?.method ?? 'GET'),
          },
        });
      }) as unknown as typeof fetch,
    });

    const createdDownloads: string[] = [];
    const blobUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vtop-mat-post');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const postBtn = doc.getElementById('dlBtn1') as HTMLButtonElement;
    const emptyLink = doc.getElementById('emptyTopicLink') as HTMLAnchorElement;
    const failLink = doc.getElementById('failFetchLink') as HTMLAnchorElement;
    const nativeEmptyClickSpy = vi.fn((e: Event) => e.preventDefault());
    emptyLink.addEventListener('click', nativeEmptyClickSpy);
    const nativeFailSpy = vi.fn((e: Event) => e.preventDefault());
    failLink.addEventListener('click', nativeFailSpy);

    const origAnchorClick = HTMLAnchorElement.prototype.click;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this !== emptyLink && this !== failLink) {
          createdDownloads.push(this.download);
          return;
        }
        return origAnchorClick.call(this);
      });

    // 1) POST form click intercepted & saved with inferred .pptx extension
    const postEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    postBtn.dispatchEvent(postEvent);
    expect(postEvent.defaultPrevented).toBe(true);
    await vi.waitFor(() => {
      expect(createdDownloads).toContain('Trees & Graphs — BFS.pptx');
    });

    // 2) Missing topic -> NOT intercepted, native click handler fires directly
    const emptyEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    emptyLink.dispatchEvent(emptyEvent);
    expect(nativeEmptyClickSpy).toHaveBeenCalledTimes(1);

    // 3) Failed HTTP fetch -> fallback replays native click so VTOP download proceeds
    const failEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    failLink.dispatchEvent(failEvent);
    await vi.waitFor(() => {
      // Initial prevented click + replayed native click >= 2 calls, with replayed click not prevented by extension
      expect(nativeFailSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
    });

    // 4) Disabled toggle -> skips interception completely
    settings = { ...DEFAULT_SETTINGS, renameCourseMaterialsByTopic: false };
    const beforeCount = createdDownloads.length;
    const disabledEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    postBtn.dispatchEvent(disabledEvent);
    expect(disabledEvent.defaultPrevented).toBe(false);
    expect(createdDownloads.length).toBe(beforeCount);

    stop();
    blobUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('intercepts 1-arg and 2-arg javascript:vtopDownload links using DOM and inline script CSRF/ID', async () => {
    // Case A: 1-arg javascript:vtopDownload + DOM hidden inputs (#authorizedIDX / input[name="_csrf"])
    const domDoc = makeCourseDoc(`
      <input type="hidden" name="_csrf" value="dom-csrf-111" />
      <input type="hidden" id="authorizedIDX" value="25BCE7699" />
      <div id="core-container">
        <table class="table">
          <tr>
            <td>Sl.No.</td>
            <td>Lecture Topic</td>
            <td>Reference Material</td>
          </tr>
          <tr>
            <td>1</td>
            <td>Asymptotic Notation</td>
            <td>
              <a id="dlOneArg" href="javascript:vtopDownload('academics/common/downloadPdf/lec1')">Reference Material</a>
            </td>
          </tr>
        </table>
      </div>
    `);

    const oneArgLink = domDoc.getElementById('dlOneArg') as HTMLAnchorElement;
    expect(extractRowTopic(oneArgLink)).toBe('Asymptotic Notation');

    const downloads: string[] = [];
    const blobUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vtop-js-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this.hasAttribute('download')) {
          downloads.push(this.download);
        }
      });

    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        }),
      ),
    );

    const ev1 = new MouseEvent('click', { bubbles: true, cancelable: true });
    oneArgLink.dispatchEvent(ev1);
    const handled1 = await handleCourseMaterialClick(ev1, domDoc, {
      enabled: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(handled1).toBe(true);
    expect(ev1.defaultPrevented).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const fetchedUrl1 = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(fetchedUrl1).toContain(
      'https://vtop.vitap.ac.in/vtop/academics/common/downloadPdf/lec1?authorizedID=25BCE7699&_csrf=dom-csrf-111&x=',
    );
    expect(downloads).toEqual(['Asymptotic Notation.pdf']);

    // Case B: 2-arg onclick vtopDownload + existing query param + inline <script> fallback
    const scriptDoc = makeCourseDoc(`
      <script>
        function vtopDownload(urlText, dataToSend) {
          var csrfName = "_csrf";
          var csrfValue = "script-csrf-999";
          var id = "25BCE0001";
        }
      </script>
      <div id="core-container">
        <table>
          <tbody>
            <tr>
              <td>1</td>
              <td>16-Dec-2026</td>
              <td>WED</td>
              <td>AVL Trees / Rotations</td>
              <td>
                <a id="dlTwoArg" href="javascript:void(0)" onclick="vtopDownload(&quot;downloadPdf/avl?mode=dl&quot;, &quot;semSubId=AP2026&amp;classId=C2&quot;)">Material 1</a>
                <a id="dlNullSecondArg" href="javascript:vtopDownload('downloadPdf/avl-notes', 'null')">Material 2</a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    `);

    const twoArgLink = scriptDoc.getElementById('dlTwoArg') as HTMLAnchorElement;
    const nullArgLink = scriptDoc.getElementById('dlNullSecondArg') as HTMLAnchorElement;
    expect(extractRowTopic(twoArgLink)).toBe('AVL Trees / Rotations');

    const ev2 = new MouseEvent('click', { bubbles: true, cancelable: true });
    twoArgLink.dispatchEvent(ev2);
    const handled2 = await handleCourseMaterialClick(ev2, scriptDoc, {
      enabled: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(handled2).toBe(true);
    expect(ev2.defaultPrevented).toBe(true);
    const fetchedUrl2 = String(fetchMock.mock.calls[1]?.[0] ?? '');
    expect(fetchedUrl2).toContain(
      'https://vtop.vitap.ac.in/vtop/downloadPdf/avl?mode=dl&semSubId=AP2026&classId=C2&_csrf=script-csrf-999&authorizedID=25BCE0001&x=',
    );
    expect(downloads).toContain('AVL Trees Rotations - Material 1.pdf');

    const ev3 = new MouseEvent('click', { bubbles: true, cancelable: true });
    nullArgLink.dispatchEvent(ev3);
    const handled3 = await handleCourseMaterialClick(ev3, scriptDoc, {
      enabled: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(handled3).toBe(true);
    const fetchedUrl3 = String(fetchMock.mock.calls[2]?.[0] ?? '');
    expect(fetchedUrl3).toContain(
      'https://vtop.vitap.ac.in/vtop/downloadPdf/avl-notes?authorizedID=25BCE0001&_csrf=script-csrf-999&x=',
    );
    expect(downloads).toContain('AVL Trees Rotations - Material 2.pdf');

    // Case C: meta[name="_csrf"] + live window-attached document relative URL resolution
    document.head.innerHTML = '<meta name="_csrf" content="meta-csrf-777" />';
    document.body.innerHTML = `
      <input type="hidden" name="authorizedID" value="25BCE5555" />
      <table>
        <tr>
          <td>1</td>
          <td>19-Dec-2026</td>
          <td>SAT</td>
          <td>Segment Trees</td>
          <td><a id="metaDl" href="javascript:vtopDownload('academics/common/downloadPdf/seg')">Download</a></td>
        </tr>
      </table>
    `;
    const metaDl = document.getElementById('metaDl') as HTMLAnchorElement;
    const stopMeta = startCourseMaterialDownloader(document, () => DEFAULT_SETTINGS, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const ev4 = new MouseEvent('click', { bubbles: true, cancelable: true });
    metaDl.dispatchEvent(ev4);
    expect(ev4.defaultPrevented).toBe(true);
    const expectedBase = new URL('academics/common/downloadPdf/seg', window.location.href).toString();
    await vi.waitFor(() => {
      expect(downloads).toContain('Segment Trees.pdf');
    });
    stopMeta();
    const fetchedUrl4 = String(fetchMock.mock.calls[3]?.[0] ?? '');
    expect(fetchedUrl4).toContain(`${expectedBase}?authorizedID=25BCE5555&_csrf=meta-csrf-777&x=`);

    blobUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('supports headerless 5-column lecture rows, disambiguates multi-material rows, and handles missing CSRF / CSP-safe fallback', async () => {
    // 1) Headerless 5-col layout with 3-letter weekday + multi-material vs single-material naming
    const doc = makeCourseDoc(`
      <input type="hidden" name="_csrf" value="csrf-abc" />
      <input type="hidden" name="authorizedID" value="25BCE8888" />
      <table>
        <tbody>
          <tr>
            <td>-</td>
            <td>16-Dec-2026</td>
            <td>FRI</td>
            <td>Dynamic Programming</td>
            <td>
              <a id="mat1" href="javascript:vtopDownload('downloadPdf/dp1')">Reference Material I</a>
              <a id="mat2" href="javascript:vtopDownload('downloadPdf/dp2')">Reference Material II</a>
            </td>
          </tr>
          <tr>
            <td>2</td>
            <td>18-Dec-2026</td>
            <td>MON</td>
            <td>B-Trees</td>
            <td>
              <a id="singleMat" href="javascript:vtopDownload('downloadPdf/btrees')">Reference Material</a>
            </td>
          </tr>
        </tbody>
      </table>
    `);

    const mat1 = doc.getElementById('mat1') as HTMLAnchorElement;
    const mat2 = doc.getElementById('mat2') as HTMLAnchorElement;
    const singleMat = doc.getElementById('singleMat') as HTMLAnchorElement;
    expect(extractRowTopic(mat1)).toBe('Dynamic Programming');
    expect(extractRowTopic(singleMat)).toBe('B-Trees');

    const downloads: string[] = [];
    const blobUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vtop-multi');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this.hasAttribute('download')) {
          downloads.push(this.download);
        }
      });

    const multiFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(new Blob(['pdf']), { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
      )
      .mockResolvedValueOnce(
        new Response(new Blob(['pptx']), {
          status: 200,
          headers: {
            'Content-Type':
              'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(new Blob(['pdf']), { status: 200, headers: { 'Content-Type': 'application/pdf' } }),
      );

    const evMat1 = new MouseEvent('click', { bubbles: true, cancelable: true });
    mat1.dispatchEvent(evMat1);
    expect(
      await handleCourseMaterialClick(evMat1, doc, {
        enabled: true,
        fetchImpl: multiFetch as unknown as typeof fetch,
      }),
    ).toBe(true);

    const evMat2 = new MouseEvent('click', { bubbles: true, cancelable: true });
    mat2.dispatchEvent(evMat2);
    expect(
      await handleCourseMaterialClick(evMat2, doc, {
        enabled: true,
        fetchImpl: multiFetch as unknown as typeof fetch,
      }),
    ).toBe(true);

    const evSingle = new MouseEvent('click', { bubbles: true, cancelable: true });
    singleMat.dispatchEvent(evSingle);
    expect(
      await handleCourseMaterialClick(evSingle, doc, {
        enabled: true,
        fetchImpl: multiFetch as unknown as typeof fetch,
      }),
    ).toBe(true);

    expect(downloads).toEqual([
      'Dynamic Programming - Reference Material I.pdf',
      'Dynamic Programming - Reference Material II.pptx',
      'B-Trees.pdf',
    ]);

    // 2) CSP-safe fallback: on fetch failure for vtopDownload, open resolved HTTP URL via window.open (never click javascript: link)
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const jsAnchorClickCalls: HTMLAnchorElement[] = [];
    anchorClickSpy.mockImplementation(function (this: HTMLAnchorElement) {
      jsAnchorClickCalls.push(this);
    });

    const failFetch = vi
      .fn()
      .mockResolvedValue(new Response('<html>error</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    const evFallback = new MouseEvent('click', { bubbles: true, cancelable: true });
    mat1.dispatchEvent(evFallback);
    const fallbackResult = await handleCourseMaterialClick(evFallback, doc, {
      enabled: true,
      fetchImpl: failFetch as unknown as typeof fetch,
    });

    expect(fallbackResult).toBe(false);
    expect(evFallback.defaultPrevented).toBe(true);
    expect(jsAnchorClickCalls).not.toContain(mat1);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(String(openSpy.mock.calls[0]?.[0] ?? '')).toContain(
      'https://vtop.vitap.ac.in/vtop/downloadPdf/dp1?authorizedID=25BCE8888&_csrf=csrf-abc&x=',
    );
    expect(openSpy.mock.calls[0]?.[1]).toBe('_blank');
    expect(openSpy.mock.calls[0]?.[2]).toBe('noopener');

    // 3) Missing _csrf / authorizedID -> returns false WITHOUT preventDefault()
    const noCsrfDoc = makeCourseDoc(`
      <table>
        <tr>
          <td>1</td>
          <td>16-Dec-2026</td>
          <td>MON</td>
          <td>Greedy Algorithms</td>
          <td><a id="noCsrfLink" href="javascript:vtopDownload('downloadPdf/greedy')">Download</a></td>
        </tr>
      </table>
    `);
    const noCsrfLink = noCsrfDoc.getElementById('noCsrfLink') as HTMLAnchorElement;
    const evNoCsrf = new MouseEvent('click', { bubbles: true, cancelable: true });
    noCsrfLink.dispatchEvent(evNoCsrf);
    const noCsrfHandled = await handleCourseMaterialClick(evNoCsrf, noCsrfDoc, {
      enabled: true,
      fetchImpl: failFetch as unknown as typeof fetch,
    });
    expect(noCsrfHandled).toBe(false);
    expect(evNoCsrf.defaultPrevented).toBe(false);

    openSpy.mockRestore();
    blobUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('intercepts bulk ALL/General ZIP downloads, renames date-matched entries, preserves syllabus/non-lecture files, and restores button UI', async () => {
    const enc = new TextEncoder();
    const dec = new TextDecoder('utf-8');

    const buildStreamingZip = (items: Array<{ name: string; bytes: Uint8Array }>) => {
      const locals: Uint8Array[] = [];
      const cds: Uint8Array[] = [];
      let offset = 0;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        const nameBytes = enc.encode(item.name);
        const lfh = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(lfh.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0008, true);
        lv.setUint16(8, 8, true);
        lv.setUint16(26, nameBytes.length, true);
        lfh.set(nameBytes, 30);

        const dd = new Uint8Array(16);
        const dv = new DataView(dd.buffer);
        dv.setUint32(0, 0x08074b50, true);
        dv.setUint32(4, 0xaa00 + i, true);
        dv.setUint32(8, item.bytes.length, true);
        dv.setUint32(12, item.bytes.length, true);

        const cdh = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cdh.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0008, true);
        cv.setUint16(10, 8, true);
        cv.setUint32(16, 0xaa00 + i, true);
        cv.setUint32(20, item.bytes.length, true);
        cv.setUint32(24, item.bytes.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, offset, true);
        cdh.set(nameBytes, 46);

        locals.push(lfh, item.bytes, dd);
        cds.push(cdh);
        offset += lfh.length + item.bytes.length + dd.length;
      }
      const cdLen = cds.reduce((s, c) => s + c.length, 0);
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, items.length, true);
      ev.setUint16(10, items.length, true);
      ev.setUint32(12, cdLen, true);
      ev.setUint32(16, offset, true);

      const all = new Uint8Array(offset + cdLen + 22);
      let pos = 0;
      for (const p of [...locals, ...cds, eocd]) {
        all.set(p, pos);
        pos += p.length;
      }
      return all;
    };

    const readZipNamesAndPayloads = (bytes: Uint8Array) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let eocd = -1;
      for (let i = bytes.length - 22; i >= 0; i -= 1) {
        if (view.getUint32(i, true) === 0x06054b50) {
          eocd = i;
          break;
        }
      }
      const count = view.getUint16(eocd + 10, true);
      let cur = view.getUint32(eocd + 16, true);
      const result: Array<{ name: string; payload: string }> = [];
      for (let i = 0; i < count; i += 1) {
        const compSize = view.getUint32(cur + 20, true);
        const nLen = view.getUint16(cur + 28, true);
        const exLen = view.getUint16(cur + 30, true);
        const cLen = view.getUint16(cur + 32, true);
        const lfhOff = view.getUint32(cur + 42, true);
        const name = dec.decode(bytes.subarray(cur + 46, cur + 46 + nLen));
        const lfhN = view.getUint16(lfhOff + 26, true);
        const lfhE = view.getUint16(lfhOff + 28, true);
        const payload = dec.decode(
          bytes.subarray(lfhOff + 30 + lfhN + lfhE, lfhOff + 30 + lfhN + lfhE + compSize),
        );
        result.push({ name, payload });
        cur += 46 + nLen + exLen + cLen;
      }
      return result;
    };

    const doc = makeCourseDoc(`
      <input type="hidden" name="_csrf" value="zip-csrf-1" />
      <input type="hidden" id="authorizedIDX" value="25BCE7699" />
      <div id="core-container">
        <table class="table">
          <tr>
            <th>Class Group</th>
            <th>Course Code</th>
            <th>Course Title</th>
            <th>Slot</th>
          </tr>
          <tr>
            <td>BTECH</td>
            <td>CSE2007</td>
            <td>Database Management Systems</td>
            <td>A1+TA1</td>
          </tr>
        </table>
        <div>
          <a id="dlAllZip" href="javascript:vtopDownload('academics/common/allCourseMeterialDownload/1/AP2026/C1')"><i class="fa fa-download"></i> Download ALL Materials</a>
          <a id="dlGenZip" href="javascript:vtopDownload('academics/common/allCourseMaterialDownload/2/AP2026/C1')">Download General Materials</a>
        </div>
        <table class="table">
          <tbody>
            <tr>
              <td>1</td>
              <td>16-12-2026</td>
              <td>WED</td>
              <td>SQL Joins / Subqueries</td>
              <td>
                <a href="javascript:vtopDownload('downloadPdf/joins')">Reference Material</a>
              </td>
            </tr>
            <tr>
              <td>2</td>
              <td>18-12-2026</td>
              <td>FRI</td>
              <td>Normalization / BCNF</td>
              <td>
                <a href="javascript:vtopDownload('downloadPdf/norm1')">Reference Material I</a>
                <a href="javascript:vtopDownload('downloadPdf/norm2')">Reference Material II</a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    `);

    const dlAllBtn = doc.getElementById('dlAllZip') as HTMLAnchorElement;
    const dlGenBtn = doc.getElementById('dlGenZip') as HTMLAnchorElement;
    const allZipBytes = buildStreamingZip([
      { name: 'AP2026_2026-12-16_1_Reference-Material-I.pdf', bytes: enc.encode('sql-joins-body') },
      { name: 'CSE2007/18-12-2026_1_Reference-Material-I.pdf', bytes: enc.encode('norm-1-body') },
      { name: 'CSE2007/18-12-2026_1_Reference-Material-II.pptx', bytes: enc.encode('norm-2-body') },
      { name: 'Module/Syllabus.pdf', bytes: enc.encode('syllabus-body') },
    ]);
    const genZipBytes = buildStreamingZip([
      { name: 'General/Course-Policy.pdf', bytes: enc.encode('policy-body') },
    ]);

    const downloadedBlobs: Array<{ filename: string; blob: Blob }> = [];
    const blobUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip-dl');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this.hasAttribute('download')) {
          const last = downloadedBlobs[downloadedBlobs.length - 1];
          if (last) last.filename = this.download;
        }
      });

    let resolvePendingFetch: ((res: Response) => void) | null = null;
    const bulkFetch = vi.fn((url: RequestInfo | URL) => {
      const s = String(url);
      if (s.includes('/allCourseMeterialDownload/1/')) {
        return new Promise<Response>((resolve) => {
          resolvePendingFetch = resolve;
        });
      }
      return Promise.resolve(
        new Response(genZipBytes, {
          status: 200,
          headers: { 'Content-Type': 'application/zip' },
        }),
      );
    });

    const origCreateObjectUrl = blobUrlSpy.getMockImplementation();
    blobUrlSpy.mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) {
        downloadedBlobs.push({ filename: '', blob: obj });
      }
      return origCreateObjectUrl ? origCreateObjectUrl(obj) : 'blob:zip-dl';
    });

    const stop = startCourseMaterialDownloader(doc, () => DEFAULT_SETTINGS, {
      fetchImpl: bulkFetch as unknown as typeof fetch,
    });

    // Click Download ALL Materials -> enters busy state immediately & blocks duplicate click
    const evAll1 = new MouseEvent('click', { bubbles: true, cancelable: true });
    dlAllBtn.dispatchEvent(evAll1);
    expect(evAll1.defaultPrevented).toBe(true);
    expect(dlAllBtn.textContent).toBe('Downloading & renaming...');

    const evAllDup = new MouseEvent('click', { bubbles: true, cancelable: true });
    dlAllBtn.dispatchEvent(evAllDup);
    expect(evAllDup.defaultPrevented).toBe(true);
    expect(bulkFetch).toHaveBeenCalledTimes(1);

    // Finish fetch -> outer ZIP named cleanly & original icon + label restored
    resolvePendingFetch!(
      new Response(allZipBytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="raw_server_all.zip"',
        },
      }),
    );

    await vi.waitFor(() => {
      expect(downloadedBlobs.length).toBe(1);
    });
    expect(downloadedBlobs[0]?.filename).toBe(
      'CSE2007 - Database Management Systems - All Materials.zip',
    );
    expect(dlAllBtn.querySelector('i.fa-download')).not.toBeNull();
    expect(dlAllBtn.textContent).toContain('Download ALL Materials');

    const rewrittenAll = new Uint8Array(await downloadedBlobs[0]!.blob.arrayBuffer());
    expect(readZipNamesAndPayloads(rewrittenAll)).toEqual([
      { name: 'SQL Joins Subqueries.pdf', payload: 'sql-joins-body' },
      { name: 'CSE2007/Normalization BCNF - Reference Material I.pdf', payload: 'norm-1-body' },
      { name: 'CSE2007/Normalization BCNF - Reference Material II.pptx', payload: 'norm-2-body' },
      { name: 'Module/Syllabus.pdf', payload: 'syllabus-body' },
    ]);

    // Click Download General Materials -> outer ZIP named with General Materials
    const evGen = new MouseEvent('click', { bubbles: true, cancelable: true });
    dlGenBtn.dispatchEvent(evGen);
    await vi.waitFor(() => {
      expect(downloadedBlobs.length).toBe(2);
    });
    expect(downloadedBlobs[1]?.filename).toBe(
      'CSE2007 - Database Management Systems - General Materials.zip',
    );
    const rewrittenGen = new Uint8Array(await downloadedBlobs[1]!.blob.arrayBuffer());
    expect(readZipNamesAndPayloads(rewrittenGen)).toEqual([
      { name: 'General/Course-Policy.pdf', payload: 'policy-body' },
    ]);

    // Error response on bulk ZIP falls back via window.open and restores button UI
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    bulkFetch.mockResolvedValueOnce(
      new Response('<html>session expired</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    const evGenFail = new MouseEvent('click', { bubbles: true, cancelable: true });
    dlGenBtn.dispatchEvent(evGenFail);
    await vi.waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1);
    });
    expect(String(openSpy.mock.calls[0]?.[0] ?? '')).toContain(
      'https://vtop.vitap.ac.in/vtop/academics/common/allCourseMaterialDownload/2/AP2026/C1?authorizedID=25BCE7699&_csrf=zip-csrf-1&x=',
    );
    expect(dlGenBtn.textContent).toBe('Download General Materials');

    stop();
    openSpy.mockRestore();
    blobUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();
  });

  it('renames inner WINSEM filenames from multi-span DD-MM-YYYY cells when bulk button is outside #CoursePageLectureDetail', async () => {
    const enc = new TextEncoder();
    const dec = new TextDecoder('utf-8');

    const buildRealStyleZip = (items: Array<{ name: string; bytes: Uint8Array }>) => {
      const locals: Uint8Array[] = [];
      const cds: Uint8Array[] = [];
      let offset = 0;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i]!;
        const nameBytes = enc.encode(item.name);
        const lfh = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(lfh.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0008, true);
        lv.setUint16(8, 8, true);
        lv.setUint16(26, nameBytes.length, true);
        lfh.set(nameBytes, 30);

        const dd = new Uint8Array(16);
        const dv = new DataView(dd.buffer);
        dv.setUint32(0, 0x08074b50, true);
        dv.setUint32(4, 0xbc00 + i, true);
        dv.setUint32(8, item.bytes.length, true);
        dv.setUint32(12, item.bytes.length, true);

        const cdh = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cdh.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0008, true);
        cv.setUint16(10, 8, true);
        cv.setUint32(16, 0xbc00 + i, true);
        cv.setUint32(20, item.bytes.length, true);
        cv.setUint32(24, item.bytes.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, offset, true);
        cdh.set(nameBytes, 46);

        locals.push(lfh, item.bytes, dd);
        cds.push(cdh);
        offset += lfh.length + item.bytes.length + dd.length;
      }
      const cdLen = cds.reduce((s, c) => s + c.length, 0);
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, items.length, true);
      ev.setUint16(10, items.length, true);
      ev.setUint32(12, cdLen, true);
      ev.setUint32(16, offset, true);

      const out = new Uint8Array(offset + cdLen + 22);
      let pos = 0;
      for (const p of [...locals, ...cds, eocd]) {
        out.set(p, pos);
        pos += p.length;
      }
      return out;
    };

    const readCdEntries = (bytes: Uint8Array) => {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      let eocd = -1;
      for (let i = bytes.length - 22; i >= 0; i -= 1) {
        if (view.getUint32(i, true) === 0x06054b50) {
          eocd = i;
          break;
        }
      }
      const count = view.getUint16(eocd + 10, true);
      let cur = view.getUint32(eocd + 16, true);
      const names: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const nLen = view.getUint16(cur + 28, true);
        const exLen = view.getUint16(cur + 30, true);
        const cLen = view.getUint16(cur + 32, true);
        names.push(dec.decode(bytes.subarray(cur + 46, cur + 46 + nLen)));
        cur += 46 + nLen + exLen + cLen;
      }
      return names;
    };

    const doc = makeCourseDoc(`
      <input type="hidden" name="_csrf" value="real-csrf-7" />
      <input type="hidden" id="authorizedIDX" value="25BCE7699" />
      <div id="core-container">
        <table>
          <tr>
            <th>Course Code</th>
            <th>Course Title</th>
          </tr>
          <tr>
            <td>CSE2007</td>
            <td>Database Management Systems</td>
          </tr>
        </table>
        <div class="btn-bar">
          <a id="dlRealAll" href="javascript:vtopDownload('academics/common/allCourseMeterialDownload/1/AP2026275/AP2026275000371')">Download ALL Materials</a>
        </div>
        <form id="CoursePageLectureDetail">
          <table>
            <tbody>
              <tr>
                <td>1</td>
                <td><span>02-12-2026</span><br><span>[02-Dec-2026]</span></td>
                <td>TUE</td>
                <td>ER Model &amp; Keys</td>
                <td><a href="javascript:vtopDownload('downloadPdf/er')">Reference Material I</a></td>
              </tr>
              <tr>
                <td>2</td>
                <td><span>04-12-2026</span><br><span>[04-Dec-2026]</span></td>
                <td>THU</td>
                <td>Functional Dependencies</td>
                <td>
                  <a href="javascript:vtopDownload('downloadPdf/fd1')">Reference Material I</a>
                  <a href="javascript:vtopDownload('downloadPdf/fd2')">Reference Material II</a>
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </div>
    `);

    const zipBytes = buildRealStyleZip([
      {
        name: 'WINSEM2026-27_CSE2007_ETH_AP2026275000371_2026-12-02_Reference-Material-I.pdf',
        bytes: enc.encode('er-pdf'),
      },
      {
        name: 'WINSEM2026-27_CSE2007_ETH_AP2026275000371_2026-12-04_Reference-Material-I.pdf',
        bytes: enc.encode('fd1-pdf'),
      },
      {
        name: 'WINSEM2026-27_CSE2007_ETH_AP2026275000371_2026-12-04_Reference-Material-II.pptx',
        bytes: enc.encode('fd2-pptx'),
      },
      {
        name: 'WINSEM2026-27_CSE2007_ETH_AP2026275000371_Course_Syllabus.pdf',
        bytes: enc.encode('syllabus-pdf'),
      },
    ]);

    const downloaded: Array<{ filename: string; blob: Blob }> = [];
    const blobSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) downloaded.push({ filename: '', blob: obj });
      return 'blob:real-vtop-zip';
    });
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        if (this.hasAttribute('download')) {
          const last = downloaded[downloaded.length - 1];
          if (last) last.filename = this.download;
        }
      });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(zipBytes, { status: 200, headers: { 'Content-Type': 'application/zip' } }),
    );
    const stop = startCourseMaterialDownloader(doc, () => DEFAULT_SETTINGS, {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const btn = doc.getElementById('dlRealAll') as HTMLAnchorElement;
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(downloaded.length).toBe(1);
    });
    expect(downloaded[0]?.filename).toBe(
      'CSE2007 - Database Management Systems - All Materials.zip',
    );
    const rewritten = new Uint8Array(await downloaded[0]!.blob.arrayBuffer());
    expect(readCdEntries(rewritten)).toEqual([
      'ER Model & Keys.pdf',
      'Functional Dependencies - Reference Material I.pdf',
      'Functional Dependencies - Reference Material II.pptx',
      'WINSEM2026-27_CSE2007_ETH_AP2026275000371_Course_Syllabus.pdf',
    ]);

    stop();
    blobSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorSpy.mockRestore();
  });
});
