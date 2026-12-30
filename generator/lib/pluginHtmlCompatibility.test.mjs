import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {load} = require('cheerio');

test('plugin HTML selectors retain the css-select adapter after dependency updates', () => {
    const $ = load('<main><b>Title</b><a class="source" href="/track">A &amp; B</a><!-- gap --><i>next</i></main>');
    const link = $('main:has(b) > b + a.source:not([hidden])');
    assert.equal(link.text(), 'A & B');
    assert.equal(link.next().text(), 'next');
    assert.equal(link.closest('main').find('a:first').attr('href'), '/track');
    assert.equal(link.html(), 'A &amp; B');
});

test('plugin XML parsing preserves case, CDATA, and child traversal', () => {
    const $ = load('<List><Track><![CDATA[A<B]]></Track><track>lower</track></List>', {xml: true});
    assert.equal($('List > Track').text(), 'A<B');
    const dom = require('domutils');
    const children = $('List').get(0).children;
    assert.equal(dom.findOneChild(dom.isTag, children).name, 'Track');
    assert.ok(dom.isCDATA(children[0].children[0]));
    assert.ok(dom.hasChildren(children[0]));
});

test('WebDAV directory entries parse with both the RN and Node clients', async () => {
    const xml = '<D:multistatus xmlns:D="DAV:"><D:response><D:href>/MusicFree/test.json</D:href>' +
        '<D:propstat><D:prop><D:displayname>音乐 &amp; B.json</D:displayname>' +
        '<D:getcontentlength>120</D:getcontentlength></D:prop>' +
        '<D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>';
    for (const name of ['webdav/react-native', 'webdav']) {
        const {parseXML} = await import(name);
        const {multistatus} = await parseXML(xml);
        assert.equal(multistatus.response.length, 1);
        assert.equal(multistatus.response[0].href, '/MusicFree/test.json');
        assert.equal(multistatus.response[0].propstat.prop.displayname, '音乐 & B.json');
        assert.equal(Number(multistatus.response[0].propstat.prop.getcontentlength), 120);
    }
});
