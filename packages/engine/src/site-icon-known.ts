/**
 * Well-known sites, by registrable domain: the only ones whose icon is fetched because a link to them is on someone's
 * screen, whoever wrote the link (ADR 0278 §9). Nobody can buy one of these names to learn that it was asked for, so a
 * name goes in only when its owner is a known company, institution or publisher.
 */
const NAMES = `
google.com google.com.br youtube.com youtu.be gmail.com android.com chrome.com goo.gl firebase.com
x.com twitter.com t.co facebook.com fb.com instagram.com threads.net threads.com whatsapp.com wa.me messenger.com
meta.com linkedin.com lnkd.in tiktok.com snapchat.com pinterest.com reddit.com redd.it tumblr.com discord.com
discord.gg telegram.org t.me signal.org quora.com medium.com substack.com bsky.app mastodon.social twitch.tv kick.com
vimeo.com dailymotion.com vk.com weibo.com wechat.com line.me kakao.com viber.com skype.com clubhouse.com
producthunt.com ycombinator.com wikipedia.org wikimedia.org wikidata.org wiktionary.org archive.org mozilla.org w3.org
ietf.org iso.org gnu.org microsoft.com live.com outlook.com office.com office365.com microsoftonline.com
sharepoint.com bing.com msn.com azure.com windows.com xbox.com visualstudio.com apple.com icloud.com amazon.com
amazon.com.br amazon.co.uk amazon.de amazon.fr amazon.es amazon.it amazon.ca amazon.com.mx amazon.in amazon.co.jp
amazon.com.au a.co audible.com imdb.com github.com gitlab.com bitbucket.org sourceforge.net stackoverflow.com
stackexchange.com npmjs.com pypi.org python.org nodejs.org bun.sh deno.com rust-lang.org crates.io go.dev golang.org
java.com oracle.com php.net ruby-lang.org rubyonrails.org rubygems.org packagist.org laravel.com symfony.com
djangoproject.com palletsprojects.com kotlinlang.org swift.org dart.dev flutter.dev react.dev reactnative.dev expo.dev
vuejs.org angular.dev svelte.dev nextjs.org nuxt.com vite.dev astro.build remix.run tailwindcss.com getbootstrap.com
jquery.com typescriptlang.org eslint.org prettier.io storybook.js.org playwright.dev cypress.io jestjs.io vitest.dev
babeljs.io webpack.js.org graphql.org apollographql.com docker.com kubernetes.io helm.sh terraform.io hashicorp.com
ansible.com redhat.com ubuntu.com canonical.com debian.org archlinux.org fedoraproject.org linuxfoundation.org
kernel.org apache.org nginx.org nginx.com caddyserver.com traefik.io postgresql.org mysql.com mariadb.org mongodb.com
redis.io sqlite.org elastic.co clickhouse.com neo4j.com cockroachlabs.com supabase.com neon.tech planetscale.com
turso.tech upstash.com prisma.io drizzle.team hasura.io convex.dev pocketbase.io vercel.com netlify.com cloudflare.com
fastly.com akamai.com heroku.com render.com railway.com fly.io digitalocean.com linode.com vultr.com hetzner.com
ovhcloud.com scaleway.com hostinger.com hostinger.com.br godaddy.com namecheap.com porkbun.com
gandi.net cloudinary.com imgix.com jsdelivr.com unpkg.com cdnjs.com letsencrypt.org sentry.io datadoghq.com
newrelic.com grafana.com pagerduty.com statuspage.io splunk.com logrocket.com posthog.com mixpanel.com amplitude.com
segment.com hotjar.com fullstory.com heap.io plausible.io usefathom.com launchdarkly.com circleci.com travis-ci.com
jenkins.io snyk.io sonarsource.com postman.com swagger.io openapis.org stoplight.io codepen.io codesandbox.io
stackblitz.com replit.com glitch.com jsfiddle.net observablehq.com kaggle.com huggingface.co arxiv.org openai.com
chatgpt.com sora.com anthropic.com claude.ai claude.com deepmind.google perplexity.ai mistral.ai cohere.com x.ai
grok.com deepseek.com qwen.ai moonshot.ai kimi.com z.ai minimax.io groq.com together.ai fireworks.ai replicate.com
fal.ai deepinfra.com openrouter.ai ollama.com lmstudio.ai langchain.com llamaindex.ai pinecone.io weaviate.io
qdrant.tech trychroma.com cursor.com windsurf.com lovable.dev bolt.new v0.app v0.dev midjourney.com stability.ai
runwayml.com pika.art ideogram.ai leonardo.ai elevenlabs.io heygen.com synthesia.io descript.com suno.com udio.com
character.ai poe.com you.com exa.ai tavily.com firecrawl.dev browserbase.com jasper.ai copy.ai grammarly.com deepl.com
quillbot.com otter.ai fireflies.ai modelcontextprotocol.io n8n.io zapier.com make.com ifttt.com pipedream.com
composio.dev notion.so notion.com slack.com asana.com trello.com atlassian.com atlassian.net jira.com monday.com
clickup.com linear.app basecamp.com todoist.com evernote.com airtable.com coda.io miro.com figma.com canva.com
adobe.com sketch.com framer.com webflow.com dribbble.com behance.net zeplin.io lucidchart.com lucid.app whimsical.com
excalidraw.com dropbox.com box.com onedrive.com wetransfer.com mega.nz mediafire.com loom.com zoom.us zoom.com
webex.com calendly.com cal.com doodle.com typeform.com tally.so jotform.com surveymonkey.com qualtrics.com
docusign.com docusign.net hellosign.com clicksign.com d4sign.com.br autentique.com.br 1password.com bitwarden.com
lastpass.com dashlane.com okta.com auth0.com clerk.com workos.com nordvpn.com expressvpn.com proton.me protonmail.com
fastmail.com tutanota.com yahoo.com yahoo.co.jp aol.com duckduckgo.com brave.com ecosia.org yandex.com yandex.ru
baidu.com naver.com daum.net mail.ru seznam.cz opera.com vivaldi.com wolframalpha.com salesforce.com hubspot.com
pipedrive.com zoho.com freshworks.com freshdesk.com zendesk.com intercom.com crisp.chat drift.com tawk.to gorgias.com
front.com helpscout.com close.com apollo.io clay.com lemlist.com instantly.ai outreach.io salesloft.com zoominfo.com
hunter.io rdstation.com rdstation.com.br activecampaign.com mailchimp.com klaviyo.com brevo.com sendgrid.com
mailgun.com postmarkapp.com resend.com convertkit.com kit.com beehiiv.com constantcontact.com getresponse.com
twilio.com vonage.com messagebird.com bird.com plivo.com sinch.com infobip.com zenvia.com take.net blip.ai
manychat.com chatwoot.com semrush.com ahrefs.com moz.com similarweb.com screamingfrog.co.uk buffer.com hootsuite.com
later.com sproutsocial.com metricool.com mlabs.com.br linktr.ee bit.ly tinyurl.com rebrandly.com unsplash.com
pexels.com pixabay.com shutterstock.com gettyimages.com istockphoto.com freepik.com flaticon.com envato.com
themeforest.net fontawesome.com fonts.com dafont.com giphy.com tenor.com stripe.com paypal.com wise.com revolut.com
squareup.com adyen.com braintreepayments.com checkout.com klarna.com afterpay.com plaid.com brex.com mercury.com
ramp.com payoneer.com venmo.com cash.app westernunion.com visa.com mastercard.com americanexpress.com lemonsqueezy.com
paddle.com gumroad.com quickbooks.com intuit.com xero.com freshbooks.com sap.com netsuite.com workday.com gusto.com
deel.com remote.com rippling.com bamboohr.com greenhouse.io lever.co indeed.com glassdoor.com monster.com upwork.com
fiverr.com freelancer.com toptal.com 99designs.com mercadopago.com.br mercadopago.com mercadolivre.com.br
mercadolibre.com mercadolibre.com.ar mercadolibre.com.mx pagseguro.com.br pagbank.com.br pagar.me asaas.com iugu.com
ebanx.com picpay.com nubank.com.br itau.com.br bradesco.com.br santander.com.br bb.com.br caixa.gov.br
bancointer.com.br inter.co c6bank.com.br btgpactual.com xpi.com.br stone.com.br cielo.com.br hotmart.com eduzz.com
monetizze.com.br kiwify.com.br braip.com contaazul.com omie.com.br bling.com.br tiny.com.br totvs.com nuvemshop.com.br
tiendanube.com vtex.com trayio.com lojaintegrada.com.br locaweb.com.br registro.br uol.com.br globo.com terra.com.br
ig.com.br r7.com estadao.com.br folha.com.br abril.com.br metropoles.com cnnbrasil.com.br infomoney.com.br
valor.com.br exame.com tecmundo.com.br olhardigital.com.br canaltech.com.br tecnoblog.net reclameaqui.com.br
jusbrasil.com.br www.gov.br fazenda.gov.br ibge.gov.br correios.com.br anvisa.gov.br olx.com.br enjoei.com.br
magazineluiza.com.br magalu.com americanas.com.br casasbahia.com.br submarino.com.br shopee.com.br shopee.com
kabum.com.br netshoes.com.br centauro.com.br dafiti.com.br natura.com.br ifood.com.br rappi.com.br rappi.com 99app.com
latamairlines.com voegol.com.br voeazul.com.br decolar.com cvc.com.br zapimoveis.com.br vivareal.com.br
quintoandar.com.br webmotors.com.br icarros.com.br catho.com.br vagas.com.br gupy.io infojobs.com.br drogasil.com.br
drogaraia.com.br fiocruz.br usp.br unicamp.br fgv.br shopify.com woocommerce.com wordpress.com wordpress.org wix.com
squarespace.com weebly.com bigcommerce.com magento.com prestashop.com ghost.org blogger.com joomla.org drupal.org
strapi.io sanity.io contentful.com storyblok.com elementor.com ebay.com ebay.co.uk ebay.de etsy.com aliexpress.com
alibaba.com temu.com shein.com walmart.com target.com costco.com bestbuy.com homedepot.com lowes.com ikea.com
wayfair.com newegg.com zalando.com asos.com hm.com zara.com nike.com adidas.com uniqlo.com gap.com macys.com
nordstrom.com sephora.com ulta.com flipkart.com myntra.com rakuten.com rakuten.co.jp jd.com taobao.com tmall.com
lazada.com tokopedia.com coupang.com allegro.pl bol.com coolblue.nl otto.de mediamarkt.de cdiscount.com fnac.com
carrefour.com tesco.com argos.co.uk decathlon.com craigslist.org gumtree.com kijiji.ca leboncoin.fr marktplaats.nl
kleinanzeigen.de vinted.com depop.com poshmark.com stockx.com airbnb.com airbnb.com.br booking.com expedia.com
hotels.com vrbo.com tripadvisor.com tripadvisor.com.br kayak.com kayak.com.br skyscanner.com skyscanner.net
trivago.com agoda.com hostelworld.com marriott.com hilton.com hyatt.com ihg.com accor.com uber.com lyft.com bolt.eu
cabify.com blablacar.com flixbus.com trainline.com delta.com united.com aa.com southwest.com jetblue.com lufthansa.com
airfrance.com klm.com britishairways.com iberia.com tap.pt flytap.com emirates.com qatarairways.com
turkishairlines.com ryanair.com easyjet.com flightradar24.com google.com.mx waze.com openstreetmap.org mapbox.com
here.com what3words.com doordash.com ubereats.com grubhub.com instacart.com deliveroo.co.uk justeat.co.uk
opentable.com yelp.com foursquare.com netflix.com hulu.com disneyplus.com max.com hbomax.com primevideo.com
paramountplus.com peacocktv.com crunchyroll.com spotify.com soundcloud.com deezer.com tidal.com bandcamp.com
pandora.com last.fm genius.com letterboxd.com rottentomatoes.com metacritic.com themoviedb.org goodreads.com kobo.com
scribd.com issuu.com steampowered.com steamcommunity.com epicgames.com playstation.com nintendo.com ea.com ubisoft.com
roblox.com minecraft.net riotgames.com leagueoflegends.com blizzard.com battle.net unity.com unrealengine.com itch.io
gog.com ign.com gamespot.com nytimes.com washingtonpost.com wsj.com ft.com economist.com bloomberg.com reuters.com
apnews.com bbc.com bbc.co.uk cnn.com foxnews.com nbcnews.com cbsnews.com go.com cnbc.com npr.org pbs.org usatoday.com
latimes.com theguardian.com independent.co.uk telegraph.co.uk thetimes.co.uk dailymail.co.uk sky.com aljazeera.com
dw.com france24.com lemonde.fr lefigaro.fr liberation.fr elpais.com elmundo.es abc.es lavanguardia.com marca.com
as.com repubblica.it corriere.it ilsole24ore.com spiegel.de zeit.de faz.net sueddeutsche.de bild.de heise.de nzz.ch
derstandard.at nos.nl nu.nl publico.pt dn.pt expresso.pt observador.pt clarin.com lanacion.com.ar infobae.com
eluniversal.com.mx eltiempo.com emol.com nikkei.com asahi.com yomiuri.co.jp scmp.com straitstimes.com timesofindia.com
indiatimes.com ndtv.com thehindu.com smh.com.au abc.net.au cbc.ca theglobeandmail.com politico.com axios.com
theatlantic.com newyorker.com time.com newsweek.com vox.com huffpost.com buzzfeed.com businessinsider.com forbes.com
fortune.com inc.com fastcompany.com hbr.org mckinsey.com bcg.com bain.com deloitte.com pwc.com ey.com kpmg.com
accenture.com gartner.com forrester.com statista.com crunchbase.com pitchbook.com techcrunch.com theverge.com
wired.com arstechnica.com engadget.com cnet.com zdnet.com gizmodo.com mashable.com venturebeat.com tomshardware.com
9to5mac.com macrumors.com androidauthority.com xda-developers.com slashdot.org lwn.net lobste.rs dev.to hashnode.com
freecodecamp.org smashingmagazine.com css-tricks.com alistapart.com digg.com flipboard.com investing.com
marketwatch.com morningstar.com nasdaq.com nyse.com b3.com.br tradingview.com seekingalpha.com fool.com nerdwallet.com
bankrate.com coinbase.com binance.com kraken.com coinmarketcap.com coingecko.com etherscan.io ethereum.org bitcoin.org
metamask.io opensea.io robinhood.com schwab.com fidelity.com vanguard.com etrade.com interactivebrokers.com chase.com
bankofamerica.com wellsfargo.com citi.com capitalone.com hsbc.com barclays.com santander.com bbva.com ing.com
deutsche-bank.de bnpparibas.com ubs.com goldmansachs.com morganstanley.com jpmorgan.com blackrock.com a16z.com
sequoiacap.com coursera.org edx.org udemy.com khanacademy.org duolingo.com udacity.com pluralsight.com skillshare.com
codecademy.com leetcode.com hackerrank.com brilliant.org quizlet.com chegg.com alura.com.br rocketseat.com.br mit.edu
harvard.edu stanford.edu berkeley.edu ox.ac.uk cam.ac.uk yale.edu princeton.edu cornell.edu columbia.edu cmu.edu
ethz.ch epfl.ch nature.com science.org sciencedirect.com springer.com wiley.com ieee.org acm.org jstor.org
researchgate.net academia.edu plos.org nih.gov cdc.gov who.int un.org worldbank.org imf.org oecd.org europa.eu
nasa.gov noaa.gov nist.gov usa.gov irs.gov sec.gov ftc.gov fda.gov uspto.gov census.gov whitehouse.gov congress.gov
loc.gov www.gov.uk canada.ca weather.com accuweather.com windy.com wunderground.com climatempo.com.br
webmd.com mayoclinic.org healthline.com clevelandclinic.org drugs.com medlineplus.gov espn.com nba.com nfl.com mlb.com
nhl.com fifa.com uefa.com formula1.com olympics.com cricbuzz.com espncricinfo.com transfermarkt.com flashscore.com
strava.com garmin.com fitbit.com allrecipes.com foodnetwork.com seriouseats.com bonappetit.com epicurious.com
tudogostoso.com.br starbucks.com mcdonalds.com coca-cola.com pepsico.com nestle.com unilever.com pg.com loreal.com
tesla.com ford.com gm.com chevrolet.com toyota.com honda.com nissan.com hyundai.com kia.com bmw.com mercedes-benz.com
audi.com volkswagen.com vw.com.br porsche.com ferrari.com volvocars.com fiat.com.br jeep.com renault.com peugeot.com
byd.com rivian.com samsung.com lg.com sony.com panasonic.com philips.com siemens.com bosch.com ge.com xiaomi.com
mi.com huawei.com oppo.com oneplus.com motorola.com nokia.com ericsson.com cisco.com intel.com amd.com nvidia.com
qualcomm.com arm.com broadcom.com ti.com ibm.com hp.com hpe.com dell.com lenovo.com asus.com acer.com msi.com
logitech.com razer.com corsair.com westerndigital.com seagate.com canon.com nikon.com epson.com brother.com gopro.com
dji.com bose.com sonos.com jbl.com anker.com raspberrypi.com arduino.cc adafruit.com sparkfun.com digikey.com
mouser.com vmware.com citrix.com servicenow.com snowflake.com databricks.com tableau.com powerbi.com looker.com
metabase.com getdbt.com fivetran.com airbyte.com confluent.io rabbitmq.com palantir.com autodesk.com solidworks.com
blender.org sketchup.com audacityteam.org videolan.org obsproject.com gimp.org inkscape.org libreoffice.org
mathworks.com r-project.org jupyter.org anaconda.com pytorch.org tensorflow.org scikit-learn.org pydata.org numpy.org
jetbrains.com vim.org neovim.io sublimetext.com zed.dev warp.dev iterm2.com brew.sh raycast.com alfredapp.com
verizon.com att.com t-mobile.com vodafone.com telefonica.com orange.com vivo.com.br claro.com.br tim.com.br oi.com.br
comcast.com xfinity.com ups.com fedex.com dhl.com usps.com royalmail.com maersk.com loggi.com jadlog.com.br
melhorenvio.com.br zillow.com realtor.com redfin.com trulia.com apartments.com rightmove.co.uk zoopla.co.uk
idealista.com immobilienscout24.de eventbrite.com ticketmaster.com meetup.com sympla.com.br eventim.com.br stubhub.com
luma.com lu.ma partiful.com kickstarter.com indiegogo.com gofundme.com patreon.com buymeacoffee.com ko-fi.com
change.org redcross.org unicef.org wwf.org greenpeace.org amnesty.org gatesfoundation.org ted.com
nationalgeographic.com history.com britannica.com merriam-webster.com dictionary.com thesaurus.com
oxfordlearnersdictionaries.com speedtest.net fast.com virustotal.com haveibeenpwned.com trustpilot.com g2.com
capterra.com getapp.com alternativeto.net appsumo.com openclaw.ai agentes.chat
`;

export const KNOWN_SITES: ReadonlySet<string> = new Set(NAMES.split(/\s+/).filter(Boolean));
