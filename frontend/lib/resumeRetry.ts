/**
 * Opening a dynamic page (a day, a logger) by its address serves the route's
 * shell, and Next fetches the page's own data with one request from an inline
 * script. It never retries: one dropped request left a spinner until the user
 * reloaded. This runs before Next reads that request (beforeInteractive) and
 * hands it one that tries again until the whole reply has arrived.
 *
 * `__NEXT_CLIENT_RESUME` is internal to Next. If an upgrade renames it, this
 * does nothing; tests/webResumeRetry.test.ts fails to say so.
 */
export const resumeRetryScript = `
(function(){
  var first = window.__NEXT_CLIENT_RESUME;
  if (!first) return;
  var source = Array.from(document.scripts).find(function(s){
    return s.text.indexOf('__NEXT_CLIENT_RESUME=fetch(') === 0;
  });
  if (!source) return;
  function again(){
    // Next's own script once more, so the request is exactly the same.
    var s = document.createElement('script');
    s.nonce = source.nonce;
    s.text = source.text;
    document.head.appendChild(s).remove();
    return window.__NEXT_CLIENT_RESUME;
  }
  function attempt(request, tries){
    return request.then(function(res){
      if (res.status >= 500) throw new Error('Server error ' + res.status);
      return res.clone().arrayBuffer().then(function(){ return res; });
    }).catch(function(){
      return new Promise(function(done){
        var timer = setTimeout(go, Math.min(500 * Math.pow(2, tries), 8000));
        function go(){
          clearTimeout(timer);
          window.removeEventListener('online', go);
          done();
        }
        window.addEventListener('online', go);
      }).then(function(){ return attempt(again(), tries + 1); });
    });
  }
  window.__NEXT_CLIENT_RESUME = attempt(first, 0);
})();
`
