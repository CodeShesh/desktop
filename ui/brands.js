"use strict";

const BUNDLED_BRANDS = [
  "1001tracklists", "1and1", "1dot1dot1dot1", "1panel", "1password", "2fas", "2k", "365datascience",
  "3m", "42", "4chan", "4d", "500px", "7zip", "99designs", "9gag",
  "abb", "abbott", "abbvie", "aboutdotme", "abstract", "abusedotch", "academia", "accenture",
  "accusoft", "accuweather", "acer", "acm", "acode", "actigraph", "activeloop", "activision",
  "actix", "actualbudget", "acura", "adafruit", "adaway", "adblock", "adblockplus", "addydotio",
  "adguard", "adidas", "adminer", "adonisjs", "adp", "adroll", "adventofcode", "adyen",
  "aegisauthenticator", "aeroflot", "aeromexico", "afdian", "affine", "aframe", "afterpay", "aftership",
  "agentskills", "agora", "aib", "aidungeon", "aiqfome", "airasia", "airbnb", "airbus",
  "airbyte", "aircall", "aircanada", "airchina", "airfrance", "airindia", "airplayaudio", "airplayvideo",
  "airserbia", "airtable", "airtel", "airtransat", "akamai", "akasaair", "akiflow", "alamy",
  "albertheijn", "alby", "alchemy", "aldinord", "aldisud", "alfred", "algolia", "algorand",
  "alibabacloud", "alibabadotcom", "alienware", "aliexpress", "alipay", "alist", "allegro", "alliedmodders",
  "alltrails", "almalinux", "alpinedotjs", "alpinelinux", "alternativeto", "alwaysdata", "amd", "ameba",
  "americanairlines", "americanexpress", "amg", "amp", "amul", "ana", "anaconda", "analogue",
  "andela", "androidauto", "androidstudio", "anichart", "anilist", "animalplanet", "animedotjs", "ankermake",
  "ansible", "answer", "ansys", "anta", "antdesign", "antena3", "antennapod", "anthropic",
  "antv", "anycubic", "anydesk", "anytype", "aparat", "apifox", "apmterminals", "apollographql",
  "apostrophe", "appgallery", "appian", "appimage", "appium", "apple", "applearcade", "applemusic",
  "applenews", "applepay", "applepodcasts", "appletv", "appsignal", "appsmith", "appstore", "appveyor",
  "appwrite", "aqua", "aral", "arangodb", "arc", "arcgis", "archicad", "archiveofourown",
  "archlinux", "ardour", "arduino", "argo", "argos", "ariakit", "arkecosystem", "arlo",
  "arm", "armkeil", "arstechnica", "artifacthub", "artixlinux", "artstation", "arxiv", "asahilinux",
  "asana", "asciidoctor", "asciinema", "asda", "aseprite", "assemblyscript", "asterisk", "astonmartin",
  "astra", "astral", "astro", "asus", "atandt", "atari", "atlasos", "atlassian",
  "auchan", "audacity", "audi", "audible", "audiobookshelf", "audioboom", "audiomack", "audiotechnica",
  "aurelia", "autentique", "auth0", "authentik", "autocad", "autocannon", "autodesk", "autodeskmaya",
  "autodeskrevit", "autohotkey", "autoit", "automattic", "autoprefixer", "autozone", "avajs", "avaloniaui",
  "avast", "avianca", "avira", "avm", "await", "awesomelists", "awesomewm", "awwwards",
  "axios", "axisbank", "b4x", "babel", "babelio", "babylondotjs", "backblaze", "backbone",
  "backendless", "backstage", "backstage_casting", "badoo", "baidu", "bakalari", "bamboo", "bambulab",
  "bandcamp", "bandlab", "bandrautomation", "bandsintown", "bankofamerica", "barclays", "baremetrics", "barmenia",
  "basecamp", "baserow", "baseui", "basicattentiontoken", "bastyon", "bat", "bata", "battledotnet",
  "bazel", "beatport", "beats", "beatsbydre", "beatstars", "beekeeperstudio", "behance", "beijingsubway",
  "bem", "bentley", "bento", "bentobox", "bentoml", "bereal", "betfair", "betterauth",
  "betterdiscord", "betterstack", "bevy", "bigbasket", "bigbluebutton", "bigcartel", "bigcommerce", "bilibili",
  "billboard", "bim", "binance", "biolink", "biome", "bisecthosting", "bit", "bitbucket",
  "bitcoin", "bitcoincash", "bitcoinsv", "bitcomet", "bitdefender", "bitly", "bitrise", "bitsy",
  "bittorrent", "bitwarden", "bitwig", "black", "blackberry", "blackmagicdesign", "blazemeter", "blazor",
  "blender", "blibli", "blockbench", "blockchaindotcom", "blogger", "bloglovin", "blueprint", "bluesky",
  "bluesound", "bluetooth", "bmcsoftware", "bmw", "bnbchain", "boardgamegeek", "boat", "boehringeringelheim",
  "boeing", "bohemiainteractive", "bombardier", "bookalope", "bookbub", "bookingdotcom", "bookmeter", "bookmyshow",
  "bookstack", "boost", "boosty", "boots", "borgbackup", "bosch", "bose", "botblecms",
  "boulanger", "bower", "box", "boxysvg", "braintree", "braintrust", "brandfetch", "brandfolder",
  "brave", "breaker", "brenntag", "brevo", "brex", "bricks", "britishairways", "bruno",
  "bsd", "bspwm", "bt", "buddy", "budibase", "buefy", "buffer", "bugatti",
  "bugcrowd", "buhl", "buildkite", "builtbybit", "bukalapak", "bulma", "bun", "bungie",
  "bunnydotnet", "bunq", "burgerking", "burpsuite", "burton", "buymeacoffee", "buysellads", "buzzfeed",
  "bvg", "byjus", "bytedance", "c", "cachet", "cachyos", "caddy", "cadillac",
  "cafepress", "cairographics", "cairometro", "caixabank", "cakephp", "caldotcom", "calendly", "calibreweb",
  "campaignmonitor", "camunda", "canvas", "capacitor", "caprover", "cardano", "cardmarket", "carlsberggroup",
  "carrd", "carrefour", "carthrottle", "carto", "cashapp", "castbox", "castorama", "castro",
  "caterpillar", "cbc", "cbs", "ccc", "ccleaner", "cdprojekt", "ce", "celery",
  "celestron", "centos", "ceph", "cesium", "chai", "chainguard", "chainlink", "chakraui",
  "changedetection", "channel4", "charles", "chartdotjs", "chartmogul", "chase", "chatbot", "chatwoot",
  "checkio", "checkmarx", "checkmk", "chedraui", "chef", "chemex", "chessdotcom", "chevrolet",
  "chinaeasternairlines", "chinarailway", "chinasouthernairlines", "chocolatey", "chromatic", "chromewebstore", "chrysler", "chupachups",
  "cilium", "cinema4d", "cinnamon", "cinny", "circle", "circleci", "circuitverse", "cirrusci",
  "cisco", "citrix", "citroen", "civicrm", "civo", "clarifai", "claris", "clarivate",
  "claude", "claudecode", "clerk", "clevercloud", "clickhouse", "clickup", "cline", "clion",
  "clockify", "clojure", "cloud66", "cloudbees", "cloudcannon", "cloudera", "cloudflare", "cloudflarepages",
  "cloudflareworkers", "cloudfoundry", "cloudinary", "cloudnativebuild", "cloudron", "cloudsmith", "cloudways", "clubforce",
  "clubhouse", "clyp", "cmake", "cncf", "cnes", "cnet", "cnn", "cobalt",
  "cocacola", "cockpit", "cockroachlabs", "cocos", "coda", "codacy", "codeblocks", "codecademy",
  "codeceptjs", "codechef", "codeclimate", "codecov", "codecrafters", "codefactor", "codeforces", "codefresh",
  "codeigniter", "codemagic", "codementor", "codemirror", "codenewbie", "codeproject", "coder", "coderabbit",
  "codersrank", "coderwall", "codesandbox", "codeship", "codesignal", "codestream", "codewars", "codingame",
  "codingninjas", "codio", "coffeescript", "coggle", "coinbase", "coinmarketcap", "collaboraonline", "comicfury",
  "comma", "commerzbank", "commitlint", "commodore", "commonlisp", "commonworkflowlanguage", "compilerexplorer", "composer",
  "comptia", "comsol", "conan", "concourse", "condaforge", "conekta", "confluence", "construct3",
  "consul", "contabo", "contactlesspayment", "containerd", "contao", "contensis", "contentful", "continente",
  "contributorcovenant", "convertio", "convex", "cookiecutter", "coolermaster", "coolify", "coop", "copaairlines",
  "coppel", "cora", "coreldraw", "coronaengine", "coronarenderer", "corsair", "couchbase", "counterstrike",
  "countingworkspro", "coursera", "coveralls", "coze", "cpanel", "cplusplus", "cplusplusbuilder", "craftcms",
  "craftsman", "cratedb", "crayon", "creality", "createreactapp", "creativecommons", "creativetechnology", "credly",
  "crehana", "crewai", "crewunited", "criticalrole", "crowdin", "crowdsource", "crunchbase", "crunchyroll",
  "cryengine", "cryptomator", "cryptpad", "crystal", "csdn", "css", "cssdesignawards", "cssmodules",
  "csswizardry", "cts", "cucumber", "cultura", "curl", "curseforge", "cursor", "customink",
  "cyberdefenders", "cycling74", "cypress", "cytoscapedotjs", "d", "d3", "dacia", "daf",
  "dailydotdev", "dailymotion", "daisyui", "dapr", "darkreader", "dart", "darty", "daserste",
  "dash", "dash0", "dashlane", "dask", "dassaultsystemes", "databricks", "datacamp", "datadog",
  "datadotai", "datagrip", "dataiku", "datastax", "datefns", "datev", "datocms", "datto",
  "davinciresolve", "dazhongdianping", "dazn", "dbeaver", "dblp", "dcentertainment", "debridlink", "decapcms",
  "decentraland", "dedge", "deepcool", "deepgram", "deepin", "deepl", "deepmind", "deepnote",
  "deepseek", "deezer", "deliveroo", "dell", "delonghi", "delphi", "delta", "denodeploy",
  "denon", "dependabot", "depositphotos", "derspiegel", "deutschebahn", "deutschebank", "deutschepost", "deutschetelekom",
  "deutschewelle", "devbox", "devdotto", "devexpress", "deviantart", "devpost", "devrant", "dgraph",
  "dhl", "diagramsdotnet", "dialogflow", "diaspora", "dictionarydotcom", "digg", "digikeyelectronics", "digitalocean",
  "dinersclub", "dior", "directus", "discogs", "discord", "discorddotjs", "discourse", "discover",
  "disqus", "disroot", "distrobox", "distrokid", "django", "dji", "dlib", "dlna",
  "dlthub", "dm", "dmm", "docker", "docsdotrs", "docsify", "doctrine", "docusaurus",
  "dodopayments", "dogecoin", "doi", "dolby", "dolphin", "doordash", "dota2", "dotenv",
  "dovecot", "dovetail", "downdetector", "doxygen", "dpd", "dragonframe", "draugiemdotlv", "dreamstime",
  "dribbble", "drizzle", "drone", "drooble", "dropbox", "drupal", "dsautomobiles", "dts",
  "dtube", "ducati", "duckdb", "duckduckgo", "dungeonsanddragons", "dunked", "dunzo", "duolingo",
  "duplicati", "dvc", "dwavesystems", "dwm", "dynatrace", "e", "e3", "ea",
  "eac", "eagle", "easyeda", "easyjet", "ebay", "ebox", "eclipseadoptium", "eclipseche",
  "eclipseide", "eclipsejetty", "eclipsemosquitto", "eclipsevertdotx", "ecosia", "ecovacs", "edeka", "edgeimpulse",
  "editorconfig", "edotleclerc", "educative", "edx", "egghead", "egnyte", "eight", "eightsleep",
  "ejs", "elastic", "elasticcloud", "elasticsearch", "elasticstack", "elavon", "electron", "electronbuilder",
  "electronfiddle", "elegoo", "element", "elementary", "elementor", "elevenlabs", "eleventy", "elgato",
  "elixir", "elk", "elm", "elsevier", "embarcadero", "embark", "emberdotjs", "emby",
  "emirates", "emlakjet", "endeavouros", "enpass", "ens", "ente", "enterprisedb", "envato",
  "envoyproxy", "epel", "epicgames", "epson", "equinixmetal", "eraser", "ericsson", "erlang",
  "erpnext", "esbuild", "esea", "eslgaming", "eslint", "esotericsoftware", "esphome", "espressif",
  "esri", "etcd", "ethereum", "ethers", "ethiopianairlines", "etihadairways", "etsy", "europeanunion",
  "eventstore", "evernote", "everydotorg", "excalidraw", "exordo", "exoscale", "expedia", "expensify",
  "expertsexchange", "expo", "express", "expressdotcom", "expressvpn", "eyeem", "f1", "f5",
  "facebook", "facebookgaming", "facebooklive", "faceit", "facepunch", "fairphone", "faker", "falco",
  "falcon", "fampay", "fandango", "fandom", "fanfou", "fantom", "farcaster", "fareharbor",
  "farfetch", "fastapi", "fastify", "fastlane", "fastly", "fathom", "fauna", "favro",
  "fedex", "feedly", "ferrari", "ferrarinv", "ferretdb", "ffmpeg", "fi", "fiat",
  "fidoalliance", "fifa", "fig", "figma", "figshare", "fila", "filament", "filedotio",
  "filen", "files", "filezilla", "fillout", "fineco", "fing", "firebase", "firefish",
  "fireflyiii", "firefox", "firefoxbrowser", "fireship", "firewalla", "first", "fishaudio", "fitbit",
  "fivem", "fiverr", "fizz", "flashforge", "flask", "flat", "flathub", "flickr",
  "flightaware", "flipboard", "floatplane", "flood", "flower", "fluentbit", "fluke", "flutter",
  "fluxer", "flydotio", "flyway", "fmod", "fnac", "folium", "folo", "fonoma",
  "fontawesome", "fontbase", "fontforge", "foobar2000", "foodpanda", "ford", "formbricks", "formik",
  "formspree", "formstack", "fortinet", "fortnite", "fortran", "fossa", "fossilscm", "foundryvirtualtabletop",
  "foursquare", "fox", "foxtel", "fozzy", "framer", "framework", "framework7", "franprix",
  "frappe", "fraunhofergesellschaft", "freebsd", "freecad", "freelancer", "freelancermap", "freenas", "freenet",
  "freepik", "freetube", "fresh", "freshrss", "frigate", "fritz", "frontendmentor", "frontify",
  "fsharp", "fubo", "fueler", "fugacloud", "fujifilm", "fujitsu", "furaffinity", "furrynetwork",
  "fusionauth", "futurelearn", "fyle", "g2", "g2a", "g2g", "galaxus", "gamedeveloper",
  "gamejolt", "gameloft", "gamemaker", "gamescience", "gandi", "garmin", "gatling", "gatsby",
  "gcore", "gdal", "geeksforgeeks", "generalelectric", "generalmotors", "genius", "geocaching", "geode",
  "geopandas", "gerrit", "getx", "ghost", "ghostery", "ghostfolio", "ghostty", "giphy",
  "gitbook", "gitcode", "gitconnected", "gitea", "gitee", "gitextensions", "gitforwindows", "github",
  "githubactions", "githubpages", "githubsponsors", "gitignoredotio", "gitkraken", "gitlab", "gitlfs", "gitpod",
  "gitter", "glance", "glassdoor", "gldotinet", "glide", "glitch", "globus", "glovo",
  "gltf", "gmail", "gmx", "gnome", "gnometerminal", "gnuicecat", "go", "gocd",
  "godaddy", "gofundme", "gogdotcom", "gojek", "goland", "goldmansachs", "goodreads", "google",
  "googleadmob", "googleads", "googleadsense", "googleanalytics", "googleappsscript", "googleassistant", "googleauthenticator", "googlebigquery",
  "googlebigtable", "googlecalendar", "googlecampaignmanager360", "googlecardboard", "googlecast", "googlechat", "googlechrome", "googlechronicle",
  "googleclassroom", "googlecloud", "googlecloudcomposer", "googlecloudspanner", "googlecloudstorage", "googlecolab", "googlecontaineroptimizedos", "googledataflow",
  "googledataproc", "googledisplayandvideo360", "googledocs", "googledrive", "googleearth", "googleearthengine", "googlefonts", "googleforms",
  "googlegemini", "googlehome", "googlejules", "googlekeep", "googlelens", "googlemaps", "googlemarketingplatform", "googlemeet",
  "googlemessages", "googlenearby", "googlenews", "googlepay", "googlephotos", "googleplay", "googlepubsub", "googlescholar",
  "googlesearchconsole", "googlesheets", "googleslides", "googlestreetview", "googlesummerofcode", "googletagmanager", "googletasks", "googletranslate",
  "googletv", "gotomeeting", "gplv3", "grab", "gradio", "gradle", "grafana", "grammarly",
  "grandfrais", "grapheneos", "graphite", "graphql", "grav", "gravatar", "graylog", "greatlearning",
  "greenhouse", "greensock", "greptimedb", "griddotai", "gridsome", "grocy", "groupme", "groupon",
  "grunt", "gsap", "gsk", "gsma", "gsmarenadotcom", "gstreamer", "guangzhoumetro", "guilded",
  "guitarpro", "gumroad", "gumtree", "gunicorn", "gurobi", "gusto", "gutenberg", "h2database",
  "h3", "habr", "hackaday", "hackclub", "hackerearth", "hackernoon", "hackerone", "hackerrank",
  "hackmd", "hackster", "hackthebox", "hal", "handlebarsdotjs", "handm", "handshake", "handshake_protocol",
  "happycow", "harmonyos", "hashicorp", "hashnode", "haskell", "hasura", "hatenabookmark", "havells",
  "haxe", "haystack", "hbo", "hbomax", "hcl", "hdfcbank", "headlessui", "headphonezone",
  "headspace", "hearth", "hearthisdotat", "hedera", "helium", "heliumbrowser", "helix", "hellofresh",
  "hellyhansen", "helm", "helpdesk", "helpscout", "hepsiemlak", "here", "hermes", "heroicgameslauncher",
  "heroui", "hetzner", "hevy", "hexlet", "hexo", "hey", "hibernate", "hibob",
  "hilton", "hiltonhotelsandresorts", "hitachi", "hive", "hive_blockchain", "hivemq", "homarr", "homeadvisor",
  "homeassistant", "homeassistantcommunitystore", "homebrew", "homebridge", "homepage", "homify", "honda", "honey",
  "honeybadger", "honeygain", "hono", "honor", "hootsuite", "hoppscotch", "hostinger", "hotelsdotcom",
  "hotjar", "hotwire", "houdini", "houzz", "hp", "hsbc", "htc", "htcvive",
  "html5", "htmlacademy", "htmx", "htop", "httpie", "huawei", "hubspot", "huggingface",
  "hugo", "humblebundle", "humhub", "hungryjacks", "husqvarna", "hyper", "hyperskill", "hyperx",
  "hypothesis", "hyprland", "hyundai", "i18next", "i3", "iata", "ibeacon", "iberia",
  "iced", "iceland", "icicibank", "icinga", "icloud", "icomoon", "icon", "iconfinder",
  "iconjar", "icons8", "icq", "ieee", "ifixit", "ifood", "ifttt", "igdb",
  "ign", "iheartradio", "ikea", "iledefrancemobilites", "ilovepdf", "imagedotsc", "imagej", "imagetoolbox",
  "imdb", "imessage", "imgur", "immer", "immersivetranslate", "immich", "imou", "improvmx",
  "indeed", "indiansuperleague", "indiehackers", "indieweb", "indigo", "inductiveautomation", "inertia", "infiniti",
  "infinityfree", "influxdb", "infomaniak", "infoq", "infosys", "infracost", "infuse", "ingress",
  "inkdrop", "inoreader", "inquirer", "insomnia", "inspire", "insta360", "instacart", "instagram",
  "instapaper", "instatus", "instructables", "instructure", "intel", "intellijidea", "interactiondesignfoundation", "interactjs",
  "interbase", "intercom", "intermarche", "internetarchive", "internetcomputer", "intigriti", "intuit", "invidious",
  "invoiceninja", "iobroker", "ionic", "ionos", "ios", "iris", "irobot", "isc2",
  "isro", "issuu", "istio", "itchdotio", "iterm2", "itunes", "itvx", "iveco",
  "jaeger", "jameson", "jamstack", "japanairlines", "jasmine", "jbl", "jcb", "jdoodle",
  "jeep", "jellyfin", "jest", "jet", "jetblue", "jetbrains", "jetpackcompose", "jfrog",
  "jfrogpipelines", "jinja", "jio", "jira", "jirasoftware", "jitpack", "jitsi", "johndeere",
  "joomla", "joplin", "jordan", "jouav", "jovian", "jquery", "jrgroup", "jsdelivr",
  "jsfiddle", "json", "jsonwebtokens", "jsr", "jss", "juce", "juejin", "juke",
  "julia", "junipernetworks", "junit5", "jupyter", "just", "justeat", "justgiving", "k3s",
  "k6", "kaggle", "kagi", "kahoot", "kaios", "kakao", "kakaotalk", "kalilinux",
  "kamailio", "kaniko", "karakeep", "karlsruherverkehrsverbund", "kasasmart", "kashflow", "kaspersky", "katana",
  "kaufland", "kde", "kdeneon", "kdenlive", "kdeplasma", "keenetic", "keepachangelog", "keepassxc",
  "keeper", "keeweb", "kenmei", "kentico", "keploy", "keras", "keybase", "keycdn",
  "keystone", "kfc", "khanacademy", "khronosgroup", "kia", "kibana", "kick", "kickstarter",
  "kik", "kingstontechnology", "kinopoisk", "kinsta", "kirby", "kit", "kitsu", "klarna",
  "kleinanzeigen", "klm", "klook", "knative", "knexdotjs", "knime", "knip", "knowledgebase",
  "known", "koa", "koc", "kodak", "kodi", "kodular", "koenigsegg", "kofax",
  "kofi", "komoot", "konami", "kong", "kongregate", "konva", "koreader", "kotlin",
  "koyeb", "kred", "krita", "ktm", "ktor", "kuaishou", "kubernetes", "kubespray",
  "kubuntu", "kucoin", "kueski", "kuma", "kununu", "kuula", "kx", "kyocera",
  "labex", "labview", "lada", "lamborghini", "langchain", "langchaincorporate", "langflow", "langgraph",
  "languagetool", "lapce", "laragon", "laravel", "laravelhorizon", "laravelnova", "lastdotfm", "lastpass",
  "latex", "launchpad", "lazarus", "lazyvim", "lbry", "leaderprice", "leaflet", "leagueoflegends",
  "leanpub", "leetcode", "lefthook", "legacygames", "leica", "lemonsqueezy", "lenovo", "lens",
  "leptos", "lequipe", "lerna", "leroymerlin", "leslibraires", "less", "letterboxd", "levelsdotfyi",
  "lg", "liberadotchat", "librariesdotio", "librarything", "libreoffice", "libretranslate", "libretube", "librewolf",
  "libuv", "lichess", "lidl", "lifx", "lightburn", "lighthouse", "lightning", "limesurvey",
  "line", "lineageos", "linear", "lining", "linkerd", "linkfire", "linksys", "linktree",
  "linkvertise", "linphone", "lintcode", "linux", "linuxcontainers", "linuxfoundation", "linuxmint", "linuxprofessionalinstitute",
  "linuxserver", "lionair", "liquibase", "listenhub", "listmonk", "lit", "litecoin", "literal",
  "litiengine", "livechat", "livejournal", "livekit", "livewire", "llvm", "lmms", "lmstudio",
  "local", "localsend", "localxpose", "locust", "lodash", "logmein", "logseq", "logstash",
  "longhorn", "looker", "loom", "loop", "loopback", "loops", "lootcrate", "lospec",
  "lotpolishairlines", "lottiefiles", "ltspice", "lua", "luau", "lubuntu", "lucia", "lucid",
  "lucide", "ludwig", "lufthansa", "lumen", "lunacy", "luogu", "lutris", "lvgl",
  "lydia", "lyft", "m5stack", "macos", "macpaw", "macports", "macys", "magasinsu",
  "magic", "magisk", "mahindra", "mailbox", "mailchimp", "maildotcom", "maildotru", "mailgun",
  "mailtrap", "mainwp", "majorleaguehacking", "make", "makerbot", "malt", "malwarebytes", "mambaui",
  "mamp", "man", "manageiq", "mangacollec", "mangaupdates", "manjaro", "mapbox", "mapillary",
  "maplibre", "maptiler", "mariadb", "mariadbfoundation", "marko", "marriott", "marvelapp", "maserati",
  "mastercard", "mastercomfig", "mastodon", "materialdesign", "materialformkdocs", "matillion", "matomo", "matrix",
  "matterdotjs", "mattermost", "matternet", "mautic", "max", "maxplanckgesellschaft", "maytag", "mazda",
  "maze", "mcafee", "mcdonalds", "mclaren", "mdblist", "mdbook", "mdnwebdocs", "mdx",
  "mealie", "mediafire", "mediamarkt", "mediapipe", "mediatek", "medibangpaint", "medium", "medusa",
  "meetup", "mega", "meilisearch", "meituan", "meizu", "mendeley", "mentorcruise", "mercadopago",
  "merck", "mermaid", "messenger", "meta", "metabase", "metacritic", "metafilter", "metager",
  "metasploit", "meteor", "metro", "metrodelaciudaddemexico", "metrodemadrid", "metrodeparis", "mewe", "mezmo",
  "mg", "microbit", "microdotblog", "microeditor", "micropython", "microstation", "microstrategy", "midi",
  "migadu", "mihon", "mihoyo", "mikrotik", "milanote", "milvus", "mingww64", "mini",
  "minio", "mintlify", "minutemailer", "miraheze", "miro", "mistralai", "mitsubishi", "mix",
  "mixcloud", "mixpanel", "mlb", "mlflow", "mobx", "mobxstatetree", "mocha", "mockserviceworker",
  "modal", "modelcontextprotocol", "modelscope", "modin", "modrinth", "modx", "mojeek", "moleculer",
  "momenteo", "moneygram", "mongodb", "mongoose", "mongoosedotws", "monica", "monkeytie", "monogame",
  "monoprix", "monster", "monzo", "moo", "moodle", "moonrepo", "moonshotai", "moq",
  "moqups", "morrisons", "moscowmetro", "motorola", "movistar", "mozilla", "mpv", "mqtt",
  "msi", "msibusiness", "mta", "mtr", "mubi", "mui", "muller", "mullvad",
  "multisim", "mumble", "muo", "mural", "musicbrainz", "myanimelist", "myget", "myob",
  "myshows", "myspace", "mysql", "n26", "n8n", "namebase", "namecheap", "namemc",
  "namesilo", "namuwiki", "nano", "napster", "nasa", "nationalgrid", "nationalrail", "nativescript",
  "natsdotio", "naver", "nba", "nbb", "nbc", "ndi", "ndr", "near",
  "nebula", "nec", "nederlandsespoorwegen", "neo4j", "neon", "neptune", "nestjs", "netapp",
  "netbsd", "netcup", "netdata", "neteasecloudmusic", "netflix", "netgear", "netim", "netlify",
  "nette", "netto", "neutralinojs", "newbalance", "newegg", "newgrounds", "newjapanprowrestling", "newpipe",
  "newrelic", "newyorktimes", "nexon", "nextbike", "nextbilliondotai", "nextcloud", "nextdns", "nextdoor",
  "nextdotjs", "nextflow", "nextra", "nfc", "nfcore", "nginx", "nginxproxymanager", "ngrok",
  "nhl", "nhost", "nicehash", "niconico", "nike", "nikon", "nim", "nissan",
  "nobaralinux", "nodedotjs", "nodegui", "nodemon", "nodered", "nokia", "nomad", "norco",
  "nordicsemiconductor", "nordvpn", "normalizedotcss", "norton", "norwegian", "note", "notebooklm", "notepadplusplus",
  "notesnook", "notion", "notist", "nounproject", "novu", "now", "npm", "nrwl",
  "nsis", "ntfy", "nubank", "nucleo", "nuget", "nuke", "numba", "numpy",
  "nunjucks", "nushell", "nutanix", "nuxt", "nvidia", "nvm", "nx", "nxp",
  "nzxt", "o2", "obb", "observable", "obsidian", "obsstudio", "obtainium", "oclc",
  "oclif", "octanerender", "octave", "octobercms", "octoprint", "octopusdeploy", "oculus", "odido",
  "odin", "odnoklassniki", "odoo", "odysee", "ohdear", "okcupid", "okta", "okx",
  "ollama", "omadacloud", "oneplus", "onestream", "onlyfans", "onlyoffice", "onnx", "onstar",
  "opel", "open3d", "openaccess", "openaigym", "openapiinitiative", "openbadges", "openbsd", "openbugbounty",
  "opencage", "opencode", "opencollective", "opencontainersinitiative", "opencritic", "opencv", "openfaas", "opengl",
  "openhab", "openid", "openjsfoundation", "openlayers", "openmediavault", "openmined", "opennebula", "openproject",
  "openrouter", "openscad", "opensea", "opensearch", "opensourceinitiative", "openssl", "openstack", "openstreetmap",
  "opensuse", "opentext", "opentofu", "opentui", "openverse", "openvpn", "openwrt", "openzeppelin",
  "openzfs", "opera", "operagx", "opnsense", "oppo", "opsgenie", "opslevel", "optimism",
  "optuna", "orange", "orchardcore", "orcid", "oreilly", "org", "organicmaps", "origin",
  "ory", "osano", "osf", "osgeo", "osmand", "osmc", "osu", "otto",
  "outline", "overcast", "overleaf", "ovh", "owasp", "owncloud", "oxc", "oxygen",
  "oyo", "p5dotjs", "packer", "packt", "paddle", "paddlepaddle", "paddypower", "padlet",
  "pagekit", "pagerduty", "pagespeedinsights", "pagseguro", "palantir", "paloaltonetworks", "paloaltosoftware", "panasonic",
  "pandas", "pandora", "pangolin", "pantheon", "paperlessngx", "paperspace", "paperswithcode", "paradoxinteractive",
  "paramountplus", "paritysubstrate", "parrotsecurity", "parsedotly", "passbolt", "passport", "pastebin", "patreon",
  "payback", "paychex", "payhip", "payloadcms", "payoneer", "paypal", "paysafe", "paytm",
  "pcgamingwiki", "pdm", "pdq", "peakdesign", "pearson", "peerlist", "pegasusairlines", "peloton",
  "penny", "penpot", "percy", "perforce", "perl", "perplexity", "persistent", "personio",
  "petsathome", "peugeot", "pexels", "pfsense", "phabricator", "philipshue", "phoenixframework", "phonepe",
  "photobucket", "photocrowd", "photon", "photopea", "phpbb", "phpmyadmin", "phpstorm", "pi",
  "piaggiogroup", "piapro", "picardsurgeles", "picartodottv", "picnic", "picpay", "picrew", "picsart",
  "picxy", "pihole", "pimcore", "pinboard", "pinescript", "pinetwork", "pingdom", "pinia",
  "pino", "pinterest", "pioneerdj", "pipecat", "piped", "pipx", "pivotaltracker", "piwigo",
  "pix", "pixabay", "pixelfed", "pixiv", "pixlr", "pkgsrc", "plane", "planet",
  "planetscale", "plangrid", "platformdotsh", "platformio", "platzi", "plausibleanalytics", "playcanvas", "playerdotme",
  "playerfm", "playstation", "playstation2", "playstation3", "playstation4", "playstation5", "playstationportable", "playstationvita",
  "plesk", "plex", "plotly", "plume", "pluralsight", "plurk", "pm2", "pnpm",
  "pocketbase", "pocketcasts", "podcastaddict", "podcastindex", "podman", "poe", "poetry", "polars",
  "polestar", "polkadot", "poly", "polygon", "polymerproject", "polywork", "pomerium", "pond5",
  "popos", "porkbun", "porsche", "portableappsdotcom", "portainer", "portswigger", "posit", "postcss",
  "postgresql", "posthog", "postiz", "postman", "postmates", "powers", "prdotco", "preact",
  "precommit", "prefect", "prek", "premid", "premierleague", "prepbytes", "prestashop", "presto",
  "prettier", "pretzel", "prevention", "prezi", "primefaces", "primeng", "primereact", "primevue",
  "printables", "prisma", "prismic", "privatedivision", "privateinternetaccess", "probot", "processingfoundation", "processon",
  "processwire", "producthunt", "progate", "progress", "prometheus", "pronounsdotpage", "prosemirror", "prosieben",
  "proteus", "protocolsdotio", "protodotio", "proton", "protoncalendar", "protondb", "protondrive", "protonmail",
  "protonvpn", "protools", "protractor", "proxmox", "pterodactyl", "pubg", "publons", "pubmed",
  "pug", "pulumi", "puma", "puppet", "puppeteer", "purgecss", "purism", "pushbullet",
  "pusher", "pwa", "pycharm", "pydantic", "pyg", "pypi", "pypy", "pyscaffold",
  "pysyft", "pytest", "python", "pythonanywhere", "pytorch", "pyup", "qantas", "qatarairways",
  "qbittorrent", "qdrant", "qemu", "qgis", "qi", "qiita", "qiskit", "qiwi",
  "qlik", "qlty", "qmk", "qnap", "qodo", "qq", "qt", "quad9",
  "qualcomm", "qualtrics", "qualys", "quantcast", "quantconnect", "quarkus", "quarto", "qubesos",
  "quest", "quickbooks", "quicktime", "quicktype", "quizlet", "quora", "qwant", "qwen",
  "qwik", "qwiklabs", "qzone", "r3", "rabbitmq", "racket", "radar", "radarr",
  "radiofrance", "radixui", "radstudio", "railway", "rainmeter", "rainyun", "rakuten", "rakutenkobo",
  "ram", "rancher", "rapid", "rarible", "rasa", "raspberrypi", "ratatui", "ravelry",
  "ray", "raycast", "raylib", "razer", "razorpay", "rclone", "react", "reactbootstrap",
  "reacthookform", "reactiveresume", "reactivex", "reactos", "reactquery", "reactrouter", "reacttable", "readdotcv",
  "readme", "readthedocs", "reason", "reasonstudios", "recoil", "red", "redash", "redbubble",
  "redbull", "redcandlegames", "reddit", "redhat", "redhatopenshift", "redis", "redox", "redragon",
  "redsys", "redux", "reduxsaga", "redwoodjs", "reebok", "refine", "refinedgithub", "reflex",
  "rekaui", "relay", "relianceindustrieslimited", "remark", "remedyentertainment", "remix", "removedotbg", "renault",
  "render", "renovate", "renpy", "renren", "replicate", "replit", "republicofgamers", "rescript",
  "rescuetime", "researchgate", "resend", "resharper", "resurrectionremixos", "retool", "retroachievements", "retroarch",
  "retropie", "revanced", "revealdotjs", "revenuecat", "reverbnation", "revoltdotchat", "revolut", "rewe",
  "rezgo", "rhinoceros", "rich", "rider", "rimacautomobili", "rime", "ring", "riotgames",
  "ripple", "riscv", "riseup", "ritzcarlton", "rive", "roadmapdotsh", "roamresearch", "robinhood",
  "roblox", "robloxstudio", "roboflow", "rocket", "rocketdotchat", "rockstargames", "rockwellautomation", "roku",
  "roll20", "rollbar", "rolldown", "rollsroyce", "rollupdotjs", "roon", "rootme", "roots",
  "rootsbedrock", "rootssage", "ros", "rossmann", "rotaryinternational", "rottentomatoes", "roundcube", "rsocket",
  "rss", "rstudioide", "rte", "rtl", "rtlzwei", "rtm", "rubygems", "rubymine",
  "rubyonrails", "rubysinatra", "ruff", "rumahweb", "rumble", "rundeck", "runkeeper", "runkit",
  "runrundotit", "rustdesk", "rxdb", "ryanair", "rye", "s7airlines", "sabanci", "safari",
  "sage", "sahibinden", "sailfishos", "sailsdotjs", "salla", "samsclub", "samsung", "samsungpay",
  "sanfranciscomunicipalrailway", "sanic", "saopaulometro", "sap", "sartorius", "sat1", "satellite", "saturn",
  "saucelabs", "saudia", "scala", "scalar", "scaleway", "scan", "scania", "schneiderelectric",
  "scikitlearn", "scilab", "scipy", "scopus", "scpfoundation", "scrapbox", "scrapy", "scratch",
  "screencastify", "scrimba", "scrollreveal", "scrumalliance", "scrutinizerci", "scylladb", "seafile", "seagate",
  "searxng", "seat", "seatgeek", "securityscorecard", "sefaria", "sega", "selenium", "sellfy",
  "semanticrelease", "semanticscholar", "semanticui", "semanticuireact", "semanticweb", "semaphoreci", "semrush", "semver",
  "sencha", "sennheiser", "sensu", "sentry", "sepa", "sequelize", "servbay", "serverfault",
  "serverless", "session", "sessionize", "setapp", "sfml", "shadcnui", "shadow", "shanghaimetro",
  "sharex", "sharp", "shazam", "shell", "shelly", "shenzhenmetro", "shieldsdotio", "shikimori",
  "shopee", "shopify", "shopware", "shortcut", "showpad", "showtime", "showwcase", "sidequest",
  "siemens", "sifive", "signal", "silverairways", "similarweb", "simkl", "simpleanalytics", "simplelocalize",
  "simplelogin", "simplenote", "simplex", "sinaweibo", "singaporeairlines", "singlestore", "sitecore", "sitepoint",
  "siyuan", "skaffold", "skeleton", "sketch", "sketchfab", "sketchup", "skillshare", "skoda",
  "sky", "skypack", "slackware", "slashdot", "slickpic", "slides", "slideshare", "smart",
  "smartthings", "smashingmagazine", "smoothcomp", "smrt", "smugmug", "snapchat", "snapdragon", "sncf",
  "snort", "snowflake", "snowpack", "snyk", "socialblade", "society6", "socket", "socketdotio",
  "softpedia", "sogou", "solana", "solid", "sololearn", "solus", "solveddotac", "sonar",
  "sonarqubecloud", "sonarqubeforide", "sonarqubeserver", "sonarr", "sonatype", "songkick", "songoda", "sonicwall",
  "sonos", "sony", "soriana", "soundcharts", "soundcloud", "sourceengine", "sourceforge", "sourcetree",
  "southwestairlines", "spaceship", "spacex", "spacy", "sparkar", "sparkasse", "sparkfun", "sparkpost",
  "spdx", "speakerdeck", "spectrum", "speedtest", "speedypage", "spigotmc", "spine", "spinnaker",
  "splunk", "spoj", "spond", "spotify", "spotlight", "spreadshirt", "spreaker", "spring",
  "spring_creators", "springboot", "springsecurity", "spyderide", "sqlite", "square", "squareenix", "squarespace",
  "srgssr", "ssrn", "sst", "stackbit", "stackblitz", "stackedit", "stackexchange", "stackhawk",
  "stackoverflow", "stackshare", "stadia", "staffbase", "stagetimer", "standardjs", "standardresume", "starbucks",
  "stardock", "starlingbank", "starship", "startdotgg", "startpage", "startrek", "starz", "statamic",
  "statista", "statuspage", "statuspal", "steam", "steamdb", "steamdeck", "steamworks", "steelseries",
  "steem", "steemit", "steinberg", "stellar", "stencil", "stencyl", "stimulus", "stmicroelectronics",
  "stockx", "storyblok", "strapi", "strava", "streamlabs", "streamlit", "streamrunners", "stremio",
  "stripe", "strongswan", "stryker", "stubhub", "studio3t", "styledcomponents", "stylelint", "styleshare",
  "stylus", "subaru", "sublimetext", "substack", "subtitleedit", "subversion", "suckless", "sui",
  "suitest", "sumologic", "suno", "sunrise", "supabase", "supercell", "supercrease", "supermicro",
  "superuser", "surfshark", "surrealdb", "surveymonkey", "suse", "suzuki", "svelte", "svgdotjs",
  "svgo", "svgtrace", "swagger", "swarm", "sway", "swc", "swift", "swiggy",
  "swiper", "swisscows", "swr", "symantec", "symbolab", "symfony", "symphony", "sympy",
  "syncthing", "synology", "system76", "tabelog", "tablecheck", "tacobell", "tado", "taichigraphics",
  "taichilang", "tails", "tailscale", "tailwindcss", "taipy", "taketwointeractivesoftware", "talend", "talenthouse",
  "talos", "tamiya", "tampermonkey", "tanstack", "taobao", "tapas", "target", "tarom",
  "tarteaucitron", "task", "tasmota", "tata", "taxbuzz", "tcs", "teal", "teamcity",
  "teamspeak", "teamviewer", "techcrunch", "ted", "teepublic", "teespring", "tekton", "tele5",
  "telefonica", "telegram", "telegraph", "telenor", "telequebec", "temporal", "tensorflow", "teradata",
  "teratail", "termius", "terraform", "tesco", "tesla", "testcafe", "testin", "testinglibrary",
  "testrail", "tether", "textpattern", "tga", "thangs", "thanos", "thealgorithms", "theboringcompany",
  "theconversation", "thefinals", "theguardian", "theirishtimes", "themighty", "themodelsresource", "themoviedatabase", "thenorthface",
  "theodinproject", "theplanetarysociety", "theregister", "thesoundsresource", "thespritersresource", "thestorygraph", "thewashingtonpost", "theweatherchannel",
  "thingiverse", "things", "thinkpad", "thirdweb", "threadless", "threads", "threedotjs", "threema",
  "thumbtack", "thunderbird", "thunderstore", "thurgauerkantonalbank", "thymeleaf", "ticketmaster", "tickettailor", "ticktick",
  "tidal", "tidb", "tiddlywiki", "tide", "tidyverse", "tietoevry", "tiktok", "tildapublishing",
  "tile", "timescale", "tina", "tinder", "tindie", "tinkercad", "tinygrad", "tinyletter",
  "tistory", "tldraw", "tmux", "todoist", "toggl", "toggltrack", "tokio", "tokyometro",
  "toll", "toml", "tomorrowland", "tomtom", "ton", "topcoder", "topdotgg", "toptal",
  "torbrowser", "torizon", "torproject", "toshiba", "totvs", "tourbox", "tower", "toyota",
  "tplink", "tqdm", "traccar", "tradingview", "traefikmesh", "traefikproxy", "trailforks", "trainerroad",
  "trakt", "transifex", "transmission", "transportforireland", "transportforlondon", "travisci", "treehouse", "trello",
  "trendmicro", "tresorit", "treyarch", "trezor", "tricentis", "trilium", "triller", "trillertv",
  "trimble", "trino", "tripadvisor", "tripdotcom", "trivago", "trivy", "trmnl", "trove",
  "trpc", "truenas", "trueup", "trulia", "trustedshops", "trustpilot", "tryhackme", "tryitonline",
  "tsnode", "tubi", "tui", "tumblr", "turbo", "turborepo", "turbosquid", "turkishairlines",
  "turso", "tuta", "tuxedocomputers", "tv4play", "tvtime", "twenty", "twinkly", "twinmotion",
  "twitch", "ty", "typeform", "typer", "typescript", "typo3", "typst", "uber",
  "ubereats", "ubiquiti", "ubisoft", "ublockorigin", "ubuntu", "ubuntumate", "udacity", "udemy",
  "udotsdotnews", "ufc", "uikit", "uipath", "ukca", "ultralytics", "ulule", "umbraco",
  "umbrel", "uml", "unacademy", "underarmour", "underscoredotjs", "undertale", "unicode", "unilever",
  "uniqlo", "uniqlo_ja", "unitedairlines", "unitednations", "unity", "unjs", "unlicense", "unocss",
  "unpkg", "unraid", "unrealengine", "unsplash", "unstop", "untappd", "upcloud", "uphold",
  "uplabs", "upptime", "ups", "upstash", "uptimekuma", "upwork", "uservoice", "usps",
  "utorrent", "uv", "v0", "v2ex", "v8", "vaadin", "vagrant", "valorant",
  "valve", "vanillaextract", "vapor", "vault", "vaultwarden", "vauxhall", "vbulletin", "vectary",
  "vectorlogozone", "vectorworks", "veeam", "veed", "veepee", "vegas", "velocity", "velog",
  "vencord", "venmo", "vercel", "verdaccio", "veritas", "verizon", "vespa", "vestel",
  "vexxhost", "vfairs", "viadeo", "viaplay", "viber", "viblo", "victoriametrics", "victronenergy",
  "vikunja", "vim", "vimeo", "vimeolivestream", "vinted", "virgin", "virginatlantic", "virginmedia",
  "virtualbox", "virustotal", "visa", "visualparadigm", "visx", "vite", "vitepress", "vitess",
  "vitest", "vivawallet", "vivino", "vivint", "vivo", "vk", "vlcmediaplayer", "vllm",
  "vmware", "vodafone", "voelkner", "voidlinux", "voipdotms", "volkswagen", "volvo", "vonage",
  "vorondesign", "vowpalwabbit", "vox", "vrchat", "vsco", "vscodium", "vtex", "vueuse",
  "vulkan", "vultr", "vyond", "w3schools", "wacom", "wagmi", "wagtail", "wails",
  "wakatime", "walkman", "wallabag", "walletconnect", "wantedly", "wappalyzer", "warp", "wasabi",
  "wasmcloud", "wasmer", "watchtower", "wattpad", "waze", "wazirx", "wearos", "weasyl",
  "web3dotjs", "webassembly", "webauthn", "webawesome", "webcomponentsdotorg", "webdotde", "webdriverio", "webflow",
  "webgl", "webmin", "webmoney", "webrtc", "webstorm", "webtoon", "webtrees", "wechat",
  "wegame", "weightsandbiases", "welcometothejungle", "wellfound", "wellsfargo", "wemo", "weread", "westernunion",
  "wetransfer", "wezterm", "wgpu", "what3words", "whatsapp", "wheniwork", "wikibooks", "wikidata",
  "wikidotgg", "wikidotjs", "wikimediacommons", "wikimediafoundation", "wikipedia", "wikiquote", "wikisource", "wikiversity",
  "wikivoyage", "winamp", "windsurf", "wine", "wipro", "wire", "wireguard", "wireshark",
  "wise", "wish", "wistia", "wix", "wizzair", "wolfram", "wolframlanguage", "wolframmathematica",
  "wondershare", "wondersharefilmora", "woo", "woocommerce", "wordpress", "workplace", "worldhealthorganization", "wpengine",
  "wpexplorer", "wprocket", "writedotas", "wwe", "wwise", "wxt", "wykop", "wyze",
  "x", "xampp", "xcode", "xdadevelopers", "xdotorg", "xendit", "xero", "xfce",
  "xiaohongshu", "xiaomi", "xing", "xml", "xmpp", "xo", "xrp", "xsplit",
  "xstate", "xubuntu", "xyflow", "yaak", "yabai", "yale", "yamahacorporation", "yamahamotorcorporation",
  "yaml", "yandexcloud", "ycombinator", "yelp", "yeti", "yew", "yii", "yoast",
  "yolo", "youhodler", "youtube", "youtubegaming", "youtubekids", "youtubemusic", "youtubeshorts", "youtubestudio",
  "youtubetv", "yr", "yubico", "yunohost", "zabka", "zaim", "zalando", "zalo",
  "zap", "zapier", "zara", "zazzle", "zcash", "zcool", "zdf", "zebpay",
  "zebratechnologies", "zedindustries", "zelle", "zenbrowser", "zend", "zendesk", "zenn", "zenodo",
  "zensar", "zerodha", "zerotier", "zettlr", "zhihu", "zigbee", "zigbee2mqtt", "ziggo",
  "zilch", "zillow", "zincsearch", "zingat", "zoho", "zoiper", "zomato", "zoom",
  "zorin", "zotero", "zsh", "zulip", "zyte",
];

const BUNDLED = new Set(BUNDLED_BRANDS);

const OWN_COLOUR_DRAWINGS = new Map([
  [
    "google",
    '<svg class="brand-img" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>' +
      '<path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>' +
      '<path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l3.66-2.85z" fill="#FBBC05"/>' +
      '<path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.85c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>' +
      "</svg>",
  ],
  [
    "microsoft",
    '<svg class="brand-img" viewBox="0 0 23 23" aria-hidden="true">' +
      '<rect x="0" y="0" width="11" height="11" fill="#F25022"/>' +
      '<rect x="12" y="0" width="11" height="11" fill="#7FBA00"/>' +
      '<rect x="0" y="12" width="11" height="11" fill="#00A1F1"/>' +
      '<rect x="12" y="12" width="11" height="11" fill="#FFB900"/>' +
      "</svg>",
  ],
]);

function hasBrandMark(stem) {
  return BUNDLED.has(stem) || OWN_COLOUR_DRAWINGS.has(stem);
}

const PICKER_BRANDS = [
  "google", "microsoft", "github", "gitlab", "apple", "amazon", "facebook", "instagram",
  "whatsapp", "telegram", "discord", "slack", "cloudflare", "paypal", "stripe", "netflix",
  "spotify", "youtube", "twitch", "reddit", "linkedin", "twitter", "x", "tiktok",
  "dropbox", "notion", "figma", "docker", "npm", "vercel", "digitalocean", "steam",
  "playstation", "xbox", "nintendo", "epicgames", "shopify", "ebay", "adobe", "nvidia",
  "atlassian", "jira", "trello", "bitbucket", "wordpress", "zoom", "signal", "proton",
  "protonmail", "protonvpn", "bitwarden", "gmail", "yahoo", "icloud", "bitcoin", "ethereum",
  "binance", "coinbase", "kraken", "revolut", "wise",
].filter(hasBrandMark);

const SEARCHABLE_BRANDS = [...new Set([...BUNDLED_BRANDS, ...OWN_COLOUR_DRAWINGS.keys()])].sort();

function getAutoLogo(name) {
  if (!name) return "generic";
  const n = String(name).toLowerCase().trim();
  const has = (...xs) => xs.some((x) => n.includes(x));

  if (has("google", "גוגל")) return "google";
  if (has("gmail", "ג'ימייל", "ג׳ימייל")) return "gmail";
  if (has("microsoft", "מיקרוסופט", "office", "אופיס", "outlook", "אאוטלוק", "azure")) return "microsoft";
  if (has("github", "גיטהאב")) return "github";
  if (has("gitlab", "גיטלאב")) return "gitlab";
  if (has("bitbucket")) return "bitbucket";
  if (has("facebook", "פייסבוק", " fb")) return "facebook";
  if (has("instagram", "אינסטגרם")) return "instagram";
  if (has("whatsapp", "וואטסאפ", "ווטסאפ")) return "whatsapp";
  if (has("telegram", "טלגרם")) return "telegram";
  if (has("signal")) return "signal";
  if (has("amazon", "אמזון", "aws")) return "amazon";
  if (has("apple", "אפל", "icloud", "אייקלאוד")) return has("icloud", "אייקלאוד") ? "icloud" : "apple";
  if (has("discord", "דיסקורד")) return "discord";
  if (has("slack", "סלאק")) return "slack";
  if (has("cloudflare", "קלאודפלייר")) return "cloudflare";
  if (has("paypal", "פייפאל")) return "paypal";
  if (has("stripe", "סטרייפ")) return "stripe";
  if (has("netflix", "נטפליקס")) return "netflix";
  if (has("spotify", "ספוטיפיי")) return "spotify";
  if (has("youtube", "יוטיוב")) return "youtube";
  if (has("twitch", "טוויץ")) return "twitch";
  if (has("reddit", "רדיט")) return "reddit";
  if (has("linkedin", "לינקדין")) return "linkedin";
  if (has("tiktok", "טיקטוק")) return "tiktok";
  if (has("x.com", "twitter", "טוויטר", "אקס")) return "twitter";
  if (has("dropbox", "דרופבוקס")) return "dropbox";
  if (has("notion", "נושן")) return "notion";
  if (has("figma", "פיגמה")) return "figma";
  if (has("docker", "דוקר")) return "docker";
  if (has("vercel")) return "vercel";
  if (has("npm")) return "npm";
  if (has("digitalocean", "digital ocean")) return "digitalocean";
  if (has("steam", "סטים")) return "steam";
  if (has("playstation", "פלייסטיישן", " psn")) return "playstation";
  if (has("xbox", "אקסבוקס")) return "xbox";
  if (has("nintendo", "נינטנדו", "switch")) return "nintendo";
  if (has("epic", "אפיק")) return "epicgames";
  if (has("shopify", "שופיפיי")) return "shopify";
  if (has("ebay", "איביי")) return "ebay";
  if (has("adobe", "אדובי")) return "adobe";
  if (has("nvidia", "אנבידיה")) return "nvidia";
  if (has("atlassian")) return "atlassian";
  if (has("jira", "ג'ירה")) return "jira";
  if (has("trello", "טרלו")) return "trello";
  if (has("wordpress", "וורדפרס")) return "wordpress";
  if (has("zoom", "זום")) return "zoom";
  if (has("protonvpn")) return "protonvpn";
  if (has("protonmail")) return "protonmail";
  if (has("proton", "פרוטון")) return "proton";
  if (has("bitwarden", "ביטוורדן")) return "bitwarden";
  if (has("yahoo", "יאהו")) return "yahoo";
  if (has("bitcoin", "ביטקוין", " btc")) return "bitcoin";
  if (has("ethereum", "את'ריום", " eth")) return "ethereum";
  if (has("binance", "בינאנס")) return "binance";
  if (has("coinbase", "קוינבייס")) return "coinbase";
  if (has("kraken", "קראקן")) return "kraken";
  if (has("revolut", "רבולוט")) return "revolut";
  if (has("wise", "trans" + "ferwise")) return "wise";

  return "generic";
}

function resolveBrand(logo, label) {
  if (logo && logo !== "generic") return String(logo).toLowerCase().trim();
  return getAutoLogo(label);
}

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const LETTER_OR_DIGIT = /[\p{L}\p{Nd}]/u;

function tileLetters(label) {
  const [first = [], second] = String(label || "")
    .replace(/\p{Bidi_Control}/gu, "")
    .split(/\s+/)
    .map((word) => Array.from(GRAPHEMES.segment(word), (part) => part.segment).filter((part) => LETTER_OR_DIGIT.test(part)))
    .filter((letters) => letters.length > 0);
  const shown = second ? [first[0], second[0]] : first.slice(0, 2);
  return shown.join("").toUpperCase() || "?";
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function tintFilter(id, colour) {
  if (!document.getElementById(id)) {
    let holder = document.getElementById("brand-tints");
    if (!holder) {
      holder = document.createElementNS(SVG_NAMESPACE, "svg");
      holder.id = "brand-tints";
      holder.setAttribute("width", "0");
      holder.setAttribute("height", "0");
      holder.setAttribute("aria-hidden", "true");
      document.body.append(holder);
    }
    const filter = document.createElementNS(SVG_NAMESPACE, "filter");
    const region = { id, x: "0", y: "0", width: "1", height: "1", "color-interpolation-filters": "sRGB" };
    for (const [name, value] of Object.entries(region)) filter.setAttribute(name, value);
    const flood = document.createElementNS(SVG_NAMESPACE, "feFlood");
    if (colour) flood.setAttribute("flood-color", colour);
    const cut = document.createElementNS(SVG_NAMESPACE, "feComposite");
    cut.setAttribute("in2", "SourceAlpha");
    cut.setAttribute("operator", "in");
    filter.append(flood, cut);
    holder.append(filter);
  }
  return "url(#" + id + ")";
}

function brandFile(stem, lazy) {
  const img = document.createElement("img");
  img.className = "brand-img";
  img.alt = "";
  img.draggable = false;
  if (lazy) img.loading = "lazy";
  const paint = window.BRAND_COLOURS[stem] || "";
  const colour = paint.slice(0, 6);
  tintFilter("brand-ink");
  if (colour) img.style.setProperty("--brand-tint", tintFilter("brand-tint-" + colour, "#" + colour));
  if (paint.endsWith("L")) img.classList.add("brand-ink-on-light");
  if (paint.endsWith("D")) img.classList.add("brand-ink-on-dark");
  img.src = "assets/brands/" + stem + ".svg";
  return img;
}

function drawBrandLogo(slot, logo, label, { lazy = false } = {}) {
  const stem = resolveBrand(logo, label);
  if (OWN_COLOUR_DRAWINGS.has(stem)) {
    slot.innerHTML = OWN_COLOUR_DRAWINGS.get(stem);
  } else if (BUNDLED.has(stem)) {
    slot.replaceChildren(brandFile(stem, lazy));
  } else {
    const letters = document.createElement("span");
    letters.className = "brand-initial";
    letters.dir = "auto";
    letters.textContent = tileLetters(label);
    slot.replaceChildren(letters);
  }
}

function hasBrandLogo(logo, label) {
  return hasBrandMark(resolveBrand(logo, label));
}

window.Brands = {
  BUNDLED_BRANDS,
  PICKER_BRANDS,
  SEARCHABLE_BRANDS,
  getAutoLogo,
  resolveBrand,
  drawBrandLogo,
  hasBrandLogo,
};
