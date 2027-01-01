// 海棠文学 (www.haitang30.com) — MyDouyin novel plugin, rewritten from live site probing 2027-01-01.
// Observed: pages are GBK-encoded with no charset header. The host
// TextDecoder only supports utf-8, so GBK decode/encode uses the embedded
// table below (see gbkInit).
//   home / thumbnail cards /book/{id}.html (cover img.haitang30.com/image/..)
//   categories /list/{n}.html paged /list/{n}/{page}.html (n=1..11)
//   detail /book/{id}.html: meta + chapter links /book/{id}/{chapterId}.html
//     (latest-chapters block repeats at top/bottom; dedup + sort by chapter id = reading order)
//   chapter body in #htmlContent split by <br>, prev/next chapter links beside it
//   search POST /modules/article/search.php with GBK-encoded searchkey
//     (UTF-8 keywords return an empty shell; GBK bytes are required);
//     searchtype=author searches by author (merged into search results)
//   ranks /top/{allvisit|lastupdate|postdate}/ table rows
//     (书名/最新章节/作者/指数/更新时间/连载状态）, 完本 /wanben/ 热门完本 list;
//   detail shows 字数：N 阅读数：N
"use strict";

var FALLBACK_BASE = "https://www.haitang30.com";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
var CATS = {
  "1": "玄幻奇幻", "2": "武侠仙侠", "3": "都市言情", "4": "科幻网游", "5": "惊悚悬疑",
  "6": "耽美同人", "7": "穿越架空", "8": "高辣浓情", "9": "禁忌百合", "10": "精品文学", "11": "恐怖灵异"
};

function base() {
  try {
    if (typeof host !== "undefined" && host && host.config) {
      var c = host.config();
      if (c && c.baseUrl) return String(c.baseUrl).replace(/\/+$/, "");
    }
  } catch (e) {}
  return FALLBACK_BASE;
}

// Chapter ids handed to the host are encodeURIComponent(bookId) + ":" +
// encodeURIComponent(chapterId), so readChapter can recover both parts
// however the host passes them back (directory pick, prev/next, resume).
function encChapterId(bookId, chapterId) {
  if (chapterId == null || String(chapterId) === "") return "";
  return encodeURIComponent(String(bookId)) + ":" + encodeURIComponent(String(chapterId));
}
function decIdPart(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
// Accepts (bookId, "" | encodedId | bareChapterId), a single encoded id, or
// an object {book_id/bookId/id, item_id/itemId/chapter_id/episode_id/token}.
// chapterId "" means the host wants the first chapter.
function parseChapterArgs(bookId, itemId) {
  var b = "", c = "";
  function applyObj(o) {
    var ob = o.book_id != null ? o.book_id : o.bookId != null ? o.bookId : o.id;
    var oc = o.item_id != null ? o.item_id : o.itemId != null ? o.itemId :
      o.chapter_id != null ? o.chapter_id : o.episode_id != null ? o.episode_id : o.token;
    if (ob != null && String(ob) !== "") b = String(ob);
    if (oc != null && String(oc) !== "") c = String(oc);
  }
  if (bookId && typeof bookId === "object") applyObj(bookId);
  else if (bookId != null) b = String(bookId);
  if (itemId && typeof itemId === "object") applyObj(itemId);
  else if (itemId != null && String(itemId) !== "") c = String(itemId);
  if (c.indexOf(":") >= 0) {
    var p = c.split(":");
    if (!b || b.indexOf(":") >= 0) b = decIdPart(p[0]);
    c = decIdPart(p.slice(1).join(":"));
  }
  if (!c && b.indexOf(":") >= 0) {
    var q = b.split(":");
    c = decIdPart(q.slice(1).join(":"));
    b = decIdPart(q[0]);
  }
  if (b.indexOf(":") >= 0) b = decIdPart(b.split(":")[0]);
  return { bookId: b, chapterId: c };
}

function decodeEntities(s) {
  if (s == null) return "";
  return String(s)
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-fA-F]+);/g, function (m, n) { return String.fromCharCode(parseInt(n, 16)); })
    .replace(/&amp;/g, "&");
}
function stripTags(s) {
  return decodeEntities(String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}
// One retry: these sites occasionally reset a connection after a POST search.
async function fetchWithRetry(url, opts) {
  try { return await fetch(url, opts); }
  catch (e) { return await fetch(url, opts); }
}
async function fetchGbk(url, opts) {
  opts = opts || {};
  opts.headers = Object.assign({ "User-Agent": UA, "Accept-Language": "zh-CN,zh;q=0.9", "Referer": base() + "/" }, opts.headers || {});
  var res = await fetchWithRetry(url, opts);
  if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
  var buf = await res.arrayBuffer();
  return gbkDecodeBytes(new Uint8Array(buf));
}

// Embedded GBK codec. The host (moejs) TextDecoder only supports utf-8
// (new TextDecoder("gbk") throws RangeError on device) and host.* has no
// charset conversion API, so the table ships in the plugin: WHATWG GBK
// index for lead 0x81-0xFE x trail 0x40-0xFE (excl. 0x7F) = 23940
// codepoints, delta-zigzag-varint + raw DEFLATE + base92, generated
// offline. Search-keyword GBK encoding reverse-looks-up the same table.
var GBK_TABLE_B92 =
  "S~dT.5h5pu>l<[TAe0d,8j?WJ1xU%MAr?W55,z8|*yt^q97GH~.K0-mB`]e]HMfge@M]*jXX{aP&.kl|MwLff4=2Ir?8OCrTQ}{-" +
  "@B<D@U&VCv<2?&p4l7ps6IpwG'`#P_58[]BHai)d%#N{DIKg]lA&:x'Q.bAEAUqg&)q2AfQN5bV&/2$K!Ra*,&9G@UD$QQ3'Id_j" +
  "?dpQD<soDCZQr-GDin`WIt(sm^Z|_OQU/LRXZ5sn8CN*48sM/S,0=W=02f-J+(?YG5p/wS:;g9l8lN$ASG4Hd;`#V3<'-8W8~gXZ" +
  "T{Y+`<8im6JPCM#)TANt^l6;g02Se6F4@Wn*Vt_yV(nt5,Jhg$@'&*j^`@zB,F676E8;-]>o|oWAY?kT]KN!(-jP}2?oa}v%rN2R" +
  "P<Rq7@}b6~8]QAX@}bmLFUzg+IUQHdE&&<YHh}30894W>&,]k!![HO1*eYUEAu=5j*u(5'@cPO;+U?~BJ<7,s5?u+Z)Zg95D}5Xo" +
  "2v*S`WKfy{I~roq+*~?f-of[7*-5KE1M'[+BR)vs<A<#)'b$^W58+0#((bwGB5;0z^F){7E]bI94p;Jk/[Wpy7{ich[y/5w22nG[" +
  "5pNl|P~|5I9S:.a2[q<OHu5/BH9eHkG/#HO#nOZ*@66C.:J4$u-T*1m5TeU79#^!w-G6)>$tD@)9Z44E.#i}aOhf;q4m6_g2ya{x" +
  "7ykm'X[nkp<Z4.?Iqj^H'aA*uLz;Pw>3?Y5:{HWIW^Cl.9ft&TH^=ke2y;'%*Uqld5&fK.!O[eW4Lz4`3%Fi{BW{kh9<`h*0BWAL" +
  "&~s[)<$eek)B1,&Q@g:[3.1fc(&ZtO6W6pg)!7=;!M(DpP|8wG9>]HqRr*SJ+kM`_D`l;/$>96*XnJ5$,u<wjD},~r><H?2'%,P<" +
  "$cqzV'^:_t(mij#,SimkCrnCa3nN(rI*yXE!#!,zBMUdvCgFR7%X:Jt5t}|F'R-Jn'wvCg&C~}&?,Fv6@/-)k$q6!u:Sb4')h.>T" +
  "3m:i<!Cm}{Js+-(]M#Bt3NRW7.[.!0+6~f0RU@Nf5c7*V,^nS,O}*J3]K@>}N}M@n*'.5X4+{=<OZ`ZnYSDWK2m9:m8%Roy:$.c3" +
  "E#BHgDG:-UWMHFv'(o[&^$Uc]>3&&FXTf5Z^Ah7[ZyzbF<rtpo-c(~g?[,cX?v!TK/qyYl-?lA8Dpt<i1=w5c0K;j_ZOC!~$E^a|" +
  "L7;e<Cx:KP4-LIS94t;8?j]eXPt2{SAyQ&RZMPgUEVK98;aebN&oV)k(jV){'xlDd.9O'bXh,A-WKb,7Gde3{X@h!t(yi1$O$sN%" +
  "/FZ}|4aKrV&s1jXQAfBW)*X1`Xj4VV,wLqcR/0%0CW8<5*%]l:J.EK=Gv,HAYSe6Z:/+8a)|UEj97z{ZZ%5lPVj~i,58LDJ2her@" +
  "Yx7:Z7y`=e+P4<<<jOrC>,_$MAjc^nEoDysQItN8OcAy30Ki>h7*;ED*K=$m1Xj|QDnNbQ-oOj}Hw[t.<^=i[@+{6F,/_!KIyH13" +
  "@:bgW>!3o75fA^0,zRo8(}{XfXsf2'5jWupFtMbfEq4hIRTTyE!|w$4=oga.+^K`e*I90b4?QeZ-fO5&Eee2)D$tH,ZX3[;MGa5z" +
  "$8uV|^G.qI$yl-52VJ_w@2c@g6JF%h$N.-sIs=/w3Ti(:!*#yBKv+Mi6r;e<(m[(?;w>;dAoYW+1Z7:zJG]bhLF!&EX6]sRIz'HU" +
  "33+edBlD3#M.YD?P}{;s&R00~OWE@[TN(Kq3Nb-q7IrghN/SYGJxwmT:0WD|4RSlDE<][7SetMZ7}07DIq)}8Jxtm06+ny+Qmj:?" +
  "S:_m['{8(CZ7iW7Omx]O=Y4@f5mpp26(2bHDpJ}_)VWe!2YLS:+us20JC5WLF#lcD+1m3DYVaG~[_]K{#^B@pAC0Y+G#FX)Z$@I:" +
  "88n*qN%hd|;|e_7Mhx+h^/K/lQPV)d^-^*(6mD^IDA,Y=NHh]r+Q}6]Q@vr<6OIN_*(+TkMJwsJ&hQny1`B8#7V_OO2YngS3}o.7" +
  "BA3m^3@tChK.Hw_%ka*TWIh)f>DI?qOOy)56d[HXOj#nZFA/0t/LMO0<!LMP>B&6XX;wa3,FXb3VPOvHDthK05#,(FDt5/Z?fdc'" +
  "A!+WACy3mH=TMq0>Cvvi?sJw.1^{WkIz:p>H]2$z?I|0pG=BW2U55?sHq{!c]C+tW8iu/g7Ppu/:w>%I3!;@.+hcL&Q<d:9<7%45" +
  "L=yy{VCJXo<)@vZ*F8C?Hmj#];PtcUDMx)hB1jMu=>y)vRVOL55b9CA9/crj8b3[y=nu/{.CHq*SG;>_BN-DuW!0*h=N{P7Z@AQ=" +
  "Qo]7_Ir}U4!PjwPI8r9c5?z1]HU^KiIS?a<!;3{aX,G?xH+8KpMFd_|Q$@6wFU=6@Ezy<dExWkXXLI~z7+8WLPR/dWP}oG:Mv{MY" +
  "DGRaFK@.tQG*Yn%,L$g+Z%hYo<YiJ&6TficG[yMS)$u*)M2TC(#>tf^TlroC(j)r4]z3a~7HR9A(~}[nT-^Y#KWLV8X%kqj=HGLs" +
  "@~[}ABL((l8<}g'XJ&0)]_iZn]{kU/VA@De<$&wN/;>34[#hQ@L86LmX@>-'K5sUE5T($W/ca*F&e;<^GoCw[^K]5,'%pKvVu>U<" +
  "It1`%^e))3^kKOT6Wes(?pEv.VZ8P;T9Qk3^hCKz1jz^-Iti<)G;NKl%l3[5^0_h8(/yp.:LByO?:wR1JZZ%V[cDHJ@g.EDUfdJK" +
  "#fJ(y>1{nj;0`3b&VLqUIdHN:Ap:fMS3VB^Hxsj!'pvp2S@'hAC0'4>)'2+u@j,3>7w&1)@QX.3Xsb<JJqRU{7N,RaMlzT?FX0V5" +
  "Bb:1xBAVAD3=mI!4lx5x?LW=t;G0:pN@9RCXY)$kUNI`KEjR1]/|b'`B~nA%/2?cc:$>KG3uE4nFK,|%7?)$[.&,&c/ox{w#b03:" +
  "8@%t[Q(x`H*K$!dE-;M'*`2#y(+jzCRcPvBLMH@UQj9*OZq7*5;F~_SWHVB%1y^h~26OHSWqARu6Rp]+(mYe$AsH#{YQ=yQDNHdC" +
  "G(vxZ=n=H,XQW871RqD#Hmi}P^^T4>*??,%'{.nVPm3|3Xmsg09wl0p^Rd]P@9n]Y!F~Ck8wSCd^_cXp^Ir8R'R}i&UNvh813CCc" +
  "^R&oA(3mWK3H}V4Pm3{5&A41MKZX!L,xNxaKPZ^%),vuoX_thn?hALG^6)TI?81<w%u1K!A5+*(:;+Z&IY#z#ABY4S7!Eg53(5e$" +
  "G<{T+0)eG;QbJ?X>pU=`WDx_m(ZtDX)xC{oITg.uWHN~a.)p[f$>bgjA`wK)0>[c}.N2t*CeS.U8f-jq[EG,^1LWG60O%uF+BALe" +
  "W'P?C:V?L?@JYH^7EC5X?%36-(TSvMZ[3p+<O]aA2^{W-GvVA2>'usj[#?2NPGLwQ0?u9'D(9]r=Or]N)JUz0Q99lR^7J@25G1F~" +
  "6.#xnJo>)IR/z+{,yvwTG&B?pU/K[0>9rQ^Eh!z,?pVeu8.B1f9[M!T71+,pP`FW?&)1X%3LPENC;BPOC6GLm?]ILRX+ixT*]WB." +
  "]d_uI0=SHvM4mD#G*;c0)3f7-CA_Ge:O=NPX:soYH?eM'U,.LpZ>[KqUu]hsCjAeHKNR:1%p|9|G^PpfR{uG=&%_7kB|Xl8Pcck;" +
  "#*|yn2JvC]>M9f,KK+Zk6PA|{F<v*62VTII[,^E|@6[Uu;Ve|pA[DylZ![!)Or]U<G:8W28ln9_.*}yjI~C*f*o^Xw^'+?vAkB|J" +
  "PiWPH',MFk-TKsiGuv-)8U~Ex]F>'c3WK+YNRy1R&kHzC$?$+MA.XolP,Cy]+>:!cFDeY8Jh6Z;Su4(t)FzsM[7pdn7Zqc?)5ng_" +
  "SOP0R,4ci%B~O'dDW@ipRJKN<<5fBYA*znANYO)BSqfGE4N?}?/.7ZA%:GPIR!AAk7r*>gEF[3e2564oT~fD/Itqt=V^0=ZWx%E:" +
  "ZjP,_O@i6vC?~mu(7RR2YPv5C,1k8;4D@?m[x,qgQQ*v%G`|1<:~+>E?+fN|N)7aYSdhCR/ABV|-(bq8QH&~eTnCuK]@(7F8;(>R" +
  "(w]Zl+K#HbTx,]p9+:qaI1y.X2(`,WFiTsU[Ar[>-^#ZzC}GnyD,OZPA?sw9UpfmQ8v/I`&#xsaCsry]R'}km?Hx=RIZ{jK@5NQW" +
  "IIjR_V$EVAQ_=m.%~'m5ZkUTbT(*I,AAzeg]oJ@SDY#iN)?[.o.#r#B&#~-<!Ezw_,3i*LR?'6@X/dk$Q9XKi=x81e0N@M$$+X'e" +
  "Tq38L^tY!Y%l!uK]$;j~*1Tx^2RdilJBTvKVgil9M%]@4;}[b68EU}y[w,X;9VP{m@)K`J]hCO)Yx&zwW+BeG(B1.S],.`uZ4?RU" +
  ";FTK*MF{}gFRtN$VZ2gbVU%04%I6#3HM!q#.;Uo>>v^2XMg77!3Pi%JUfbI_#|5-FRI+J9V@k<[=IK*O?M,OX4pgN0Pd#HL5a{[K" +
  "WLT{n5`pV7?7}Cc6C'wfI[8p|U}]+T([%!RUSx/`)k>rW@i<!P;bg=hW0L?jPvY:+Rb<3{:l-kK3>K7J>M-i@YGP!S.S1bMB/Cj1" +
  "N4Q-&>x'_b.e0u9>'1ld7Fdop)@w=o>)E8MTYN6O&vi1x,/WaU>wv.0ZJ$Z?Rq-xY7/Zn)WFRfC';x|263]Et<yeqb/PEn|YASIX" +
  "&1'L[.G=9m@61s%@sO-xE3MZIFq*tHRF#0?2@2*QK6D.1<k+WA]1YPFYfF*t0sdHu%z{X#TZ*}e'PhLKIR`8XY$OLiV-m_x+rtb8" +
  "!z|jG2xbH]O!1~@A,T])S4*[f]X3(~'*M-Y-N+Fr^X+EvBHP(MXraY*+I}_w1:oo34whzD>q<xs6o8<KQ{}O2<,u]sL9Dhu[I#b;" +
  "1J?4_,MqUMNDIjC-&7cLNBOB0GW6NQGgn4T<K&#(]x-.UN|?*9<V+5:Z(Rqf/KOdGUl4^_S6qnSKatcHUN60VN1O9M1wYs*%Q{$x" +
  "YC?29GfN}EAf6a7ZqJTjWU%;_Vk%,MB+U^nS^gJgMAAG#9ZE!KJ^l{_39b^U]b~/-Mo>xNSc]tQZjx3rW$_0W5@ra4>-cO@5ssrY" +
  "598McD0XF{({~:[IBJvd,/H.|')%P'7f{qOTew/m'Y)2u?nF,g:086>^2b7AXT4^4A4x#c>F<F,Luki#^IN3aNj6!6N'Cs{9H?ms" +
  "M;i,mCD1l$JP=K'<Y,9l<G?S?1<l2,O?V$cJ,YOB[CSMY#/9w@GQwhA2){Ed<Iu9w23GZ&5H_[9ET<4W?g)d{6aR^]:{*JgSqS6s" +
  "FSHvcJ>Z6'WuzryS3~CdDS2qD*Ok552>GjX&2CmPIRFSiC]jER[;,IKON{OHS)p{>NJ|?'AiDAW0?}&A%8{,_Snk5Y=j0?:Zg'GW" +
  "Wc31N@Io{rO!BTi@]z.:<UvV&X.%(}2nKu]8P*Nl.re>}PMW{M1gwNP$TwE];s'^*Rk@k^0}U|#0xg8JMd,)]R^>;!Z`f0$$KVx[" +
  "Ty;XzVP^dl]f,0j,_']:7;a2UK(P{BZbtURVj/ZD(bPz$;_@%1;8Vg.PnU8,N`ifs*9YI'Vr<bvW'0wT#YQn&HlcSfFo+3.<~Day" +
  "$yYYX=Y%F'MiRw![;08I5+Y1*C|4^6XjjD/S~-n+)CKi~LP>eaTdx(N]+%YF/AE&3B>!Sc7A.zg=7Q^8Rs6+<9z8U<&&&m<Jc5nc" +
  "&ppQDKpbPbE/#}/-RR~?GB~QICqG7=M=Gz<*~'+<'{cm[XLGq+4;q{2!lC>zE,ODXQn~X[-eYz=/]qKV!9,{3/+;vQ2046M->m#~" +
  ")cG,i]epCb1NJ2X(imIn<Vy1V/4VKY)U,Dt5v'8F6x<N|=GR,e%m;cLD]vLfT(W_j//K']4rf-^#/kZ=OSX$U[K{OzLU0sd=C('v" +
  "HSiGU^!OSX?erG!?mi^aYrLk@*Qf}@RZQp%FU.ye'i.Z4JN@Dc9W=?3$l0%'Y1QfET~f*{*$mAHAuz6(S#US/7Ud/xU,I=$Q?7wi" +
  "%u>kmHQ;2`82M/i9.icC<QnY=$YFLp,[2[/T`T(WPjDO+F:#20]:KI<2jRK7)4/x9[^9bQWpCz$=wX`q5H&SF3OT6XQy-=W>-qvA" +
  "2oh&=S)xM67A<AKCFYY1PW%Hn9>DVQXjgJ{TYPq0(jv7[RLYz4E`,3'WgTooAo.K:<RC<sJTucb9Ru8T<tL`MUhO*)TS6DpUMQ?w" +
  "8X0b?RAhzL.BCGOLkpj|Ng|77$>&eHE2,!oI@z_m%w6Z93<[**Nk[b#%O2luOwCw?!r`o`L5r%nTAu:+!3j/Z*%7e:/i4k}HnB7t" +
  "5FB%b:^1Q=]s$L:,(cKkIu>:X/1Q$GBTE'o@U:_q(OX*I]oM8VC=`/M]pnQd.;QQ46@/4~M/s/]V!Z4s87T4w9gOIpM3:'t2)O<(" +
  ">p-E8CNIBn&/gZ9?-?lf(qm2$/&mCaLG!.W[U#=L>:alpNsa<ZI+5OXM[F>m0OJvd2&9'=VgRUGW+`%7'Px[KM'Pe2:3wi,-tkAL" +
  "^SEj3Y,R`^Cin}%NoY.3#vIp9=cH#T?-zhfI3=(5>fpO4?Wd`9ND7nQ*Hhe00VN^F?oq7vQd|O>%ypJ[DOL2DBN.dR,4?Ul3o72b" +
  "Vw(B2*kfK%$wadlWYU/kJ}H7pY4p2z7}bX'<4RX^7Td?gR2DqOD)sl3CP>'T$$OYE.muH5Ak4?wZ^vNaMdIWa[n/-'V*Uj2W2pID" +
  "OqCh;@pUm~NL|3';wEb.AkY]3Y(0g1Y?)_Z+Y*#W3I]Eo^B+deMq(xHDROOVT3vLC!&TKQ9'%FC]O2SEYl}9;8:wm5Uv0'mWW(iw" +
  "+-u+?^/f3IOK)x~X'sM7Jg@YH3{4Le(l4)[9|vK`J_>/,!(WQUIO@gR)2.f;H?%f~1|<^I5]^K%W590(NLBet*fMD.R^tIfL:BGy" +
  ",UK!j+&teOAl,iA0x6kdIZ2fe]=y6O.m.Fy#qc:=QoDz?H@ZT31.tjiHuSQuB|8dh]D7O>)>Y|1'3=BMAE6F:S~WRlM!.@u#mXbb" +
  "4k!pC>-Hqv&/5JrX>$R4Ni!eIZ26?FD[gu,5OFb+Up9[MZ3Z&LVeQaj;>j&AZTxjh'U{-(D3iHOH}'-U2>89{A_'&U[8=]EV$%Qz" +
  "1cA:d2u-ASM:-u#$|.Ul/6J{YALSQ&EY@8-]=M02[AwlOFr&uW1TY^0!S:b{Yi_CzU#zgo3yscNWn-KDF!Qf1$bZ)~Ea4!sF>:F?" +
  ".;Wc+%[xGdDE@D.3JM.q/oe+=L2Z'A,;RnW.[<b]FcMjsW#3h$ElX}L<r7OvK]G4e9GR90<Tb:OZabP&<V[+^ZtJMDQlQwxRG+fl" +
  "DJi!3[Yjvm&Y~'+LqS0n*'20g0_;TvV-5$KOzuwyZf8|/(lkJnX:Yy29^lWt8BA`W;w_ghTVk2~AU9?0[ph#2@?aCH8uPVN6[IR+" +
  "Q<a9K02M70F~z!085j%%*NR672@0%6/sp~DUDHM-(;/i=M03T'?GqW&:7C:?HOf}~KTwaOXvx]H7`DNY^d=M6$ib,kM{mcwX{%?1" +
  "R93S=+8I;XDEPAi=S/r]WZ9pZRC~hn?i/hR1D%Z'>^uFJ5q>%qM0h5yPL[9)WgJk/AL<>*)EQ^z,m{=g,`MaRV#0G0$:E|]Z=Q3?" +
  "Sm]HG07A_9T+m?Q+V3^}Ee3suR%;8L<`cyM*W'Rc/[GU12/aTcY9I4>OBO,=<=ae4=6Yy,Q9|XM:e'IpB~w6Z@V=g$+ZXkEU{2Wz" +
  "&E#F6=/oMoLTT?lU1oq8;4bVLGD8A5J|H[r/w9}*IJ~yE5v3J&<a09C[Est`WUqriM=f&{UGm|>7jLXpWxwKdQ];:,%8JNa(iei(" +
  ";xmS`SL(C~1<,7<H8dTY4Zi~0G7^h:?|i5jKqPht;[h+T7e=G>R8+p$<K63m8*Eu*'cu},/#E{w6^hk>/Y4;cN:k^qUJdhKT9.9Z" +
  "7m&62W8/l44O@-BRG:LoB~nGqEn'.1#wP:11rKxxBBFoYZM.~V>r@SHZ[H,n@EDU=8]30x5fb,6]p6$qSC9&00ZF9eC&H~JQv=8<" +
  "Ja,)2#@F7BPFDkg?5*w#K!m=I!Whjk[?USu={3;P[icRQMfrnrNJ}Y[S$gV6O0ojU@s,-l8z-NW(gve;E-Yu'<PG]=2x%KnY/wc}" +
  "Y^]Pl-WzYiO.>b`T6ujr]PJRZ+$TanTP:g>,Q{$:A~>&bCdjpX,>es>2.sPeTURAE,D`E30s}j,>=4<(2mD@4Y_=[f9?/%&OK!;j" +
  "?Z6a_V$;e9YcFDmZ`;8~'L1?+-s$#u<HE~q;oCjTT~E,Z*gRx$5XlBj5RP^8?5.{]C,BTU^UjnmXyGXo23ZpfIa|KHG&mU9MPn1J" +
  ".7J6j^$?1CYKT3tLpIy}Bia2=6(s3[Ul=b;B:EZ'TO&e?[INz1=mtgE.4zij*p(Bt)ca[uQYP@Q06$oa3zzn:')MKFN(jFb#lRF0" +
  "Alz5)6XfVnD@rFo4lw.bQw5+l.!1~6/z[$|A_sXrWqMeNUy8FEW.|4FFU%,47?h=>3bUuK<9N/57Rdi1!o|c!YV-JVCdnlGB+w7_" +
  "N6f~5]$-~K^!hwB4Zw&=It)F&V^^%'+XHdQDkHqqI^K|a6KhXoEV_ylWm1B;BmII[9np#f[j*khQhRh1M%`647*?u>.8tSb(>y+I" +
  "IU#z!,G_uoVg~5U!>7#=C:BGPGdu<)B]|k(WEJV(^<xPa($5oZU~*!Y/%m%w*g{UoZv[XU1ow{fI1E1<I>quV:!grnBZfF1,kOJL" +
  "(`3%|N<H/d$aI/k)^l'u093ii?kPPg2s<cr$#?#o]`U3`?V;tXXcdMnT2,2?=oE37^c97OIT@wx@vSjs/oHG1763^906<NE/;GHg" +
  "DjAO82{eE'^9G+<%g@z8H%4!CK)peqNjP~%;/3(w38){4W&Xs'LIW3J*bxR}Ip+BX*7,<5;-v#<AQ9De0J21]9iFakN*cZ|-iCA>" +
  "L-^;T$#k32QQ/?S&/*i88l]:?B:wyW!;LY:>+a<sUjo]D)Y=YtRI_q_XyB>T4J?pgOhFy)Vthb*7Ej#T?V.eEPZB=w1ozNu<y~H." +
  "Zk+`jOjCh>W/>cY-PSB@^6Eop:ab*T&pQ@t$+X>x>u_z1;U9]_PQhO)?C@DBOp@xIVW)JGFaIN@/AT^^5@kC4,fw6qR1^l9<|(nx" +
  "0tA@|SEbD~]rI$dFJJg>02lZK$%MVfJ%uiM;d@A2T:Jm*[dOhh&9L[g:?X%f37997Cty%]*cf@YH`R;p7#92.[,j;IYW0^3Wi]#m" +
  "J_j|oBKk6kUzQ^j7m/?U+;$[74aSY/R*af;M9rk{G[Gg{WIZ){(j0HATyAAAHAup%>E'|HFQDlM:TeiDWq_9*6thx7*-@mFJj`pr" +
  "+A]~i5$V@20mH?FH9[*vUg$1oATX%f>&J@~Wa|>DRs=1z)D+;cBTI/v2cM)88Kd;V>P_<wL5o',A7(PG:mOE5L+-9=$e.JW=YXn," +
  "3d7er^Z-1vJjesgL[S6SITNjBC&`]..bPX[/0gsSOFfIDL_`)W01Wcw[b'<6.dBy?5:0xG#UMSy&9_;w</`:3XXepQ)1=hN7bI_?" +
  "@M4M1.De9|UYioX6m0bfWifa'O[NOnU_p:)Jr~7~++Sr?.Vm<&;TY,.)d_*y!USu/^8d3lNQ~So(fH$]R*R&(Hww^h>QM|AWy+z[" +
  "524vzOq4&dXnJ:`,*~f}MfN-9%4JS>2#)Ws-T,>c^>6=Y2i{TEFiLp*52HM19dB84PX^Sx+yQLQLslk#RfEtk0.##C0w/71Z[lx'" +
  "0ulN>5I7iXB5^KM4p0e(G?DulRfa~L:Q33q!Xl{i3)FjG4=Bvh6s%O*U=S^gY/De5,7*D>E!L(sOS>g]U$8-gBBD};Gwp$&P?(5Z" +
  "0FTm1CI_>{.0?@%3MYn_%84.I-k$7/+[y5K%i<Qu*z;LtUpA@dQWzJ.7u)CXQIOSU1&L{>BKTq18NX2lKf)aq>g.*sBeZ?oI{!ja" +
  ".t,Tz5.:(>&}MgF,s7&(QW5_G:Ty-{J2TR+@LrBp'vNJ06bl;JM5m]X+FK%uNL%Jh4w227,c^y^4o_c=8;+$u@|~rl^a:#8RESa0" +
  "2ljb+$i,`fYyhL}R$3_&C`&B1*-]<<*8}c}]I6uh,xd]i%J(Ek)CX}%>$#->:#b|vFzRqQ7!7_D!Rsrc6F@*++a3/.)0I:LFJ%de" +
  "QO!&i@v|n%G|,#09&Yw3+7`QoYs:MRM:Ly`3gNK8@aB9*B,0rL;tg0rSrbOoO|9P_M8>?sGXOq^Vp@+n!$-l.Y[`LG5E5cd<H8UC" +
  "Ya.J8DJDQaLBU+jFR7=wAKL9LMng6gULvo+1ht%(Iyz|^]`lP9<+_=)U(}>MMfgH2F`%|S'R4jn+Q-L0Bjep^UoApK7:t~AOpHAx" +
  ":*?J5;{0#SP$k`s6o>qI*.14:*RA^tJ-O.L4YPo7BVk]7%r!?rRPb61E8r?v1=[g$CQv/+8l)_+*s,27IAl_7JI?e8GDe-GY]Y:;" +
  "HVoLw%V&mY]w)aC&x[oYQy;6'#7o_SM/%Gf/k{&*]EO!I6hUQvDOzi(JOa7yM1mx_$MU:5=izuvUQ@0s?{dNT]p/#QUwx0;>?VVM" +
  "T+FeQ5?nsQCMZ$F920Yx^[Uq^CABJG<>))BMTVaQQ|hYF8KAd;Jsy7q:8un44#Ku:Q9ebLK3w7OW+sf*G5>7NM)THQ47O6iDuWQB" +
  ";+FU[,XG7jX]/'@YNX~]No$7;XfUChOt_ZGN!<3TQ$w12CA4WB?%$)P4bl/3Z<23];dp5:[tPpx+P^x4I`C#K1nC^O!*TS+%(TQn" +
  "BfANy41f-1-$qs[XaC|nJ{)+WQ)k<qG3=x.UxU}-$QW[LSZgoz^/YEE^X,e^0eO$}X|=JCEij~xFIX>}(u?wrF,%2?MJi/XHRf$$" +
  "RmQ1V]mo[fExcD'<[z/p0K)JB$c2>I)nZ-7$%Z{VRH.`[?Av,TDj{?f5FK5r#]a0cEdPfvDw+Tn?j(.|1vx;g:*tYA>@F5/EBA|L" +
  "/VASB8r~VbBH#UF7rT`[<pM=OWngL^W'5WjY:^Zm6)HZX:?sv}]D/@/)U7h)#K^2BTfyRQ!z+Ji3w^4N/E##7H~e;SGBNz1[H![J" +
  "&CekDLMGl2'eA&jZ][TF02[!p:ksBeUq+?bUZ')d4)<I$Ph4f55)*Qm@@@ug(]Ow.[+[y;X;HFS6:CfR[LSG@5Wd6aA{idO-,+e;" +
  "Gr'E!JjO+CQ1&0}2xq-uI)K&|LKaWg5c#?XF'qi9PC9jqF<<nmAV*%rSuE]|J=l2bO3wWFF9V(#Cd^!g0c68.6eYQ$Z>#`PV9Flo" +
  "LS0ag3@>{rDE_5i]`(=W(A`]qPt~!KOCkUP=Vd*?=W2/tX@-#<8r@cq;#AVO7[$>s:b!$+SJvxc0='13NUeCr/z/[1S]reh8vWA." +
  "^[N^83@iBSFM=Pj0%KgxO;_}#?ZvZX1#7tvG*~5WPy*hlD^KF+.<-bhS[-Fa?VruPZXxx80lET%0Od(DS35Jw[GL`#G0}!r$=&36" +
  "-t>:X(^XbX.4K`bGM))))hs/'Wr[n!,(zy0Lua%F@+_P3GIuGUEC`j/[~e$)WnpH_GR`Sm>^+!i+1V(s/KH>xE&7sO?Z^qS:x[!`" +
  "J/3$jWh[!v<VJP_VE2GBQOerXNy!W'V*3]h4*rXFB@TmI549.'$FS$NDS{-i?c><5<_qASPPY[gOyVhb=K@p>M6CW$LHaqPL}a#p" +
  "2pQJH0<Y#k,yY,_4MBXUUh79F,WGJL/E8WpU!@lb0L*kpB+jn/0//8vLJ|mk%6m4.F])O[(ES6xKJd.Z^NB_e$!(-`Sv+zoF^.D0" +
  "'[:-tE@g]D$W~D4U'x^:E@tVwRN6;6ULxWF>{OAdO1puiXtP1r/({}JWk.Pz7jA_U*+1vM<ImiuM$%}8!Dfg=1r7@QGl/nr6'~6b" +
  "ZJ.?{%@d4,LiYrpK<#vS9$K8GEwj3+5iT:s*DRYt8.Z-u9.*~1B{8cP,6q<s^J][RBT928SBvxN^k/toZ'N[kV]mwD=~*_cI+'[u" +
  "?.u/dD3[p$?1(#l0ccanU@Ov(W(Fo-Bzlrf7yy?C)4gK70xljvB)#uU=CkeY7pfmB2X+TRUy!){Ce6s&[Ev/G[Xbs:U:x&`;wg3G" +
  "1=3Q*+*v0x'~cN@:M3KG4Ca@mGbS{9B_,k1F=4js4<|1p3,jb`V*VP|Z,SZq5^-7pGE+ft7SV?c&VZR;Bl'7M]GCneT)xOc=qQ(+" +
  "?lO*P2pdwi=P3.$-Sn&f+J^q45N,PaDzRUiGwe!dKkdN827EC4],eV|NhhPYDS=1l/MYv74N>mQE?%V6P;G9`7=0dvH%wW6;}Z`P" +
  "+@PwKN^E,):]qe&8|76b0p_x_<m1ZqVo~<M/_7l#RGxYzY~`-z.EkFXQXD{ZYF/#$PA8*R*NLMF.5it]<z(,IV;i!r;S5sKFgV$z" +
  "'t:/E-vVp;C<)?M>+$~WR33&vX$'hE0&BUDOVkvR</|?a;C1j(1R_~=7XsXoKDvvh>JJSe^Ac1]C:I[~BAy@A>l>`+O2#L+/0`0y" +
  "A2#z31sY8;8tT,sERcO_DcC6N>xkP.L=z6K;7+m|+lmY.$j[_cS*^Xx$d&gk]!*j41obuL.V]5lXsq~A,T'$@2'*5%MOE+%'lc?(" +
  ".hWm[S/$rbY&n04Z]2]B'[[!sQzm[RNhSk/D,IxKZ|rYyHXNL.>y9!L[k{^ACE3%w=1XWP+BpA]+pj?K]<RZ9AcKIO&T+X:;2,xB" +
  "ACfcxV;r$:^o]J.7}vAzT-u[THN69O*=iA#)<YLp8C[zlJetC?2B}:_NJ:sD<z(JiA#G:G$}0Vz2Xxn,^8vVM&k`DK+6?$M'FkrL" +
  "FG<5UEY8-rD+t).EeZFvU!)8+D`5b@OO4Bq/3gVP5VY8U/8UR)4/;i<?8]faNy+ua3^^49;wyR7ENPAhHp/[8)PbA)%<q`N'FC.^" +
  "E5Q&dPN[r=U1IN1RmUr+OUSY5X8BLL99ciIOQee7]Eq|vG_Kf,0x<Z^.o7x83?6*jGpV'W9's6(3[27Z0SX;WUs[Pz&^lYc(|]JW" +
  "NSm94%Wt4JD=A@5MRcSSL9Vqb4YZ34E^]]*E!xO|+Pu`)BZE|i^PH`jS.R?(WSI+>G.]6%^pqSK]z:XnO4erNR)pyDRw&2nDbtYH" +
  "Leu0h4sVNe??)[WE!6!463b%II9l^q@'$g+MF;#}[2SVBQMl&Z;PxI'>#]asPeZ)HR6~@1WDv>;LntrgGht7SJ~|>VD}[5w&+$sV" +
  "JnQp<'`fPH>mqJG+EEdn5*IfG[h]:gOO&xl(Rpc!VQW}$Hc4x[C.WS!LtpDU4x_y[RctmN2Y4>6K{pp~TYm3ZZvXCA%]2mi,Ade*" +
  "MC?;]DS'prYXU0$O=}p6'V{z<9{>nvYGrTeSYwLB0N|in-WLj5%~UcgRBz&?>m!OtIEtWd7@gNQ:GqPy+o~*0:Je%]8WHENB:dV*" +
  "]PK~7#iRdERMV,8Y05m70)gabTt=V-&/R.uE6OY<BLyJ2J(2v59`bd[^doE6L<1.:=,;BV;8'$-Qs:9X.@zxr^3|9<A2;iSJVRh^" +
  "NKd[tE8*f`0f#C?MaP)T2dJ0-@tZfUPT>S_Eu/)HE4AC6YzLgm.Gqmi'}8<y4M8*+/){&o#P$CXWm%Wx^!x;d?@MJr$;D^E3qbwJ" +
  "+Zf+C<8!2f@C~@HRO[NR*Guz~3%c]KQ2je~K32he=CzWzA%/XxB2Qdu07MQ<$0Qd~%p:Oa86DR5HQA|p%-J6/1v+C:5_7<@N2Zu'" +
  "^G]rBK1VsBFtuHOK#i(UCxb]!Lb6Ao!^xkDHE6`25!1a?^06sY5(C;UMG1dtR+wv3Dr^mJV_0pEOo%l_1@>9(NlA_3:uQETC54wT" +
  "]E~Gz[lV>TYI|*ILZzBS<@l9)L{sRCJpdeaF=~emA;]^VD'Ee)H;M~j!I7({]s[#>8/1TVX(B~9.m|NL:9PTOV!A@^%yD2~V!2$U" +
  "8U<@oS$!NYDV>:b<1a{U=56h].u(Hy?9:R@Ei1NhY&s2?1q1jQYh~/z^Kk>,CU@`SCYca2GciwgS&ExT,PLrFFt,fgJ_=vuTpjPh" +
  "D?F'D()_b-PV~{K$:,'?'eBX1XhXLo>{1Wu[rq6@CY37B&?,.TOA>~x7EC}26$jgA(srC50P(cqK*7vBFTd:rA5l<LN[b=*OHUox" +
  "OeOTk5UlVI:F{a7AposA<eE-]U>se6NfFIMCsyVc*=Q%SLTt;!:ZA+HSRGDZH0:!V6WDY,:>E]-]|qxrP6R+j>eEnoSVQdQN!^JF" +
  "@X|sQ]:[SMC]ZEv[Ix{h4=!ys(]47T^xOy9X-lT-Ynyfl<3bkO.NJtGMly{y-gYl5S,nIsCl(I?IOdZ/VJ`p41Gj_*,eRUa?xd4r" +
  "0)unMTz4s*5mYQVI0.w'/qqHX.my`LR.=TMS?<k1K5^}XQA#/r7|VUU=t4sATE0N51E5Q##,=U36=jocA-Dz}UQraW&4Rt36v$Wc" +
  ".)(W{UJUhdCHOvnB[X86.Lg//U>6'W;Y'>o?ceiL6/k.ZBYE7B?4?DX/%>H$T[YrAE>*?aCm!<eRL4D|[l&pHLj<['MC8!jWpLNd" +
  "(J*+OE-F3E%][f)-F8v1REDD%@PgK#UG-t@ZS.!;-vpBk9*X0f9swn!X;ETtSA?ag'ZCPj[#<,sL(;E.SqCELAz1jITq6NyYv5mV" +
  "37nS('NrTWYLWQu/c:qU<@AQPG[qX`[{*i*$?%Um*!a(?8HcK(PBc%4-1nn5$#SkT1`J;#C/@S_RhL10K_EYU)1S>>OL,3_EbB4L" +
  "P~.9`D~#xV@4|6Q^VR]1Xe|fnPm@.6-)C[v394$UEGuy;?`Qm%+Y!rbSS7H>=D,af?6,UW^j%?@GGe:[*#hK>Q(yK$)y`i%*8@v?" +
  "5*X>|EFaTzL&cScER+Ir7V9k8Fq).D:q>1T$pWGu(OLa5$Ms'Z5l<qs4&}h)%vI31(2Cm%%?U7E,ul[,.X3nZPbu~IO,B4W86q?0" +
  "85^ckD}bs$.{XUfGMYdfGPnP?9F{);[*B$/]'544Aj+#.YEk*'+Md?;Yz@CBX5/286B##6B%_szX=doM7i~^t<{AdN]<Z#[4U?$c" +
  "'#.Hv)5*:1KtfVd,?8P:H}[DSVSmK;<&>Kd&@,VpDCsV*5O92dYU;r>6)&R+0Z!A$Ap{=vJ{m_JD$#dSK*M`9Gmak^Zb**IAwPhc" +
  "2!F51&J$`4<_}yuI,b>P/})=RU)9YKH8l2(VgLaF4)xOB?,WxbMMf-MXDVar@FO]2T;ATs[CcoHW!1qM>)!<jYjeh/18qhG2I52)" +
  "1$ey'Pg`5Q*>Fv'C4h;2+pHzD3os(2CG6'gZ9=l_BO#N@>7ACDVkhyKPDT*{QRj5*TXlUM]z_8L72m`M<tH1XXU4YY[*4uM*$!wN" +
  "@:z:/@mc7~(|M6tD^T6V8&;&Z^5s2^</9fP3L=ai)/7lXD1}iPX=/z;][VY&+)e>ZKU$0~O@V)KPq61{#~vpRS0s&.+rLwW$:Nb." +
  "XJKOb@'T.p6|Z)5(6@E0L}2;9^-G7RAKngE:l4w3W#O%|Kk+gzO+1F,'+nZ+3;jCkMptvm6h`Fk-8'*R-^kUr8'rGMXYBF=!|yE|" +
  "H3{1P.'bnaEUW.)-hQJeW7i/yLcC`e<8)x+RCNUr4&a`NMf,cqCdk9(2Hjd9Igt^m$-~#{$Y~EAQ1Xac4^~+;>q+oo2Q9bfFzX/]" +
  "ZG_b83IIcN.W(cn;</iqXMNg)S%.>k1u9G[Jh$-s9*n8O0G@v+&$L)TM;,Q$TKs|TQ~#7:UNP%*]U-WJB)'rx]j`1E#FjqK=S3PQ" +
  "4uGj//20346u'E~Py9d.;h(@DT&T;#LlN-`^Ud-l$xn!ZFkqGIR2?}J=F!dOY`Rl:5[vC?VIvn{GLCCt$Sq~fQ.H#|L'w]j+Gr}p" +
  ":_[R<*O!PM,7A.k9F'P[On.$`>F2m^D#CT6T$FD6S]'CJErj(@]w6r|67c}D?*Y?AV,t+gF*84j=Cq<|2(k<YO{O]h(`8^7Gqgg(" +
  "XWdeFTTK5>Qb=1hN0Pjz@%6dcAW>;r<2(e>1|r3A[o7cQUE$p)[RUhrC!0J]#$E|_^Ymo46Q:I2]F/QY;myKn7a-4sK`#c:#wTQ^" +
  "X_@j9AdJp48X]NnH?Rn{^W!gI(wb<Y%Mg&Q$'iua+[?#sVWGiM?PFCYDC1fS>;0_uLsCDr+v*}D+`r=kTaqYW'rHPw7TEzE:Slr{" +
  "(9:qG*Sy)&=w'7y,sQ-XVia3P8`y>01rZUwRL)UTT9+1b]X4D^$!Y)fYqqJF#h_U?Y=@X1Vc`IC+!!A1.9;F]^?;X_Sy(iI/.!|%" +
  "#;'3)?IP~Z.rk+t^XJO%2oj66U^[,I2M~eK(:;.ZKs{B#D4rDD3rtgB4bdtII=:{S.vu%C%R:+$^hA}`*LfOYD?;W^HFp4&F8b3y" +
  "Y.s_+$,w8V/V24$?/Yt>#-kV7Q/J3^.-@EV.~R_OR~&Q;Pd^ALB*nCh;;rHd!n#:.&p?xDT;Eh+Y#IRmG,$%HOt^wrLm[Z,=Gxoh" +
  "@nGc),MR{|,=WuL.hAcwTp[-iQ@7Et)t[&-U'W#<[[AEFI-A,b),jJ61NGuPTpY,_8t65jR.E:fVmrfdE`R_COmwdK(UL/0%$FJx" +
  "Ovl&`Kn:5dZ)zr,]'t62J*Vw%XY%043,JUl.m<)Q3eh~X?RaO8.6L!IZG2]e#LA)=+-CvB(3,7XW%.WkF*4p##_XoxWq8~[D|e%s" +
  "5A?ot3CbXTQ,iDGLQlHz13e`%-<EE[3nPhE*Af|Z*I:8h%.&W`U;{>O2hRlM<{OFP-mJ=^HA+zz>lHAA-8_(/%1IBdXa7q]#Kfrz" +
  "Qb`JB9sbT<^c2ZZ28lna<^P6jH39TZ?RaJG1};1i85d%O'|_cA:+@x9]Z%D9IE-Lj=*i56IRFd$.BKM,UA)8?8o7Fx$uL.8PiF,+" +
  "1~69b'f22WS`e6@SoW?pJ2biRGC(X{NO{$$F:j_:03,+S+AEZp:at*'M`%YVSjQY@1$A)g'C1Q?^zQvM8%;Gk*RdR=Dgv4=-B`|S" +
  "EuG34ZzTr5UOA9l!x01I._fc#-qb|:C3_C5%NxyD*=bnDNE5k/%)A%Y5(GF5?v>ZQ&9*YP784lu.Txe!7z6ER=-^N7U0]QPMt^#p" +
  "G.]&3[?7TL^dQc_A`u(P=*A`}4wIIu*`'}G$zmS'X`0f|.jhq6TypGk%lK^^%L$2xGAbe9^>.joC;E3zBNrka8vSxyNO=EsZq]?S" +
  "Z@<6HS-9{GBbfJQU+$K$.(p.o/KBr~VS-j{LVV/ASK}=]!ZKGD/&f+5K=Dx%CM,5C[2DVIH'_sg7*i7~(MdhjC(h9[)2}G+1K,,." +
  "[r_b$B%@{u3Qy8E''JmnGhFWd8IW?!KKsK+Mkj]1/_I!!AYts|WxQ4`*TjS4AX#4CZ:H1N@L%##A1C}U(XS^lVtgbjYr,l^N-[4[" +
  "/&UU#BPO946Dl%U]%gTu]vqkRI]3RG&q0=1UWOx`-U)paB<+nXL$%x;BfU|D6c0|.!+*a:X41#hJ0y_RW=Lya9>o'FJ'?Qu&z'0{" +
  ";W7HqSVBYB7J*fK<OgDcPA+C[YV:wh]0n|PE1jas)$k)j:o;BR*eFgK6AK7T-5W)rAjL?%,A_GqR0dx_T):VD'*H]q[-=i?A7UF>" +
  "WUg4[Z-I&x>&BEy]Y|{),=','4VV%BF~~N[Th)G&&)e)4EBj<)@*OrLHg#3!VvB3cPH{@]BfR(*TdIGm&Ul;w08i1!2G6cSYJF_I" +
  "L/0Qv(p7@1A.BDdAWupg.k[8u;d#r^T3=PO%9v.17N1@@,wE+U(|&9l9JF4A?r<*F-yQh!>&2JP)2H$1[*??LBVL:lUcB7HK95CP" +
  ")~-0;<Vo$g?tatf)IlSIZGT@h/0zwW)3c,e-B2u2@Eong)[aC'M:cO)Sti4ZY8!H(F0q[cXAaQ:OS%aW@tl@)=t=p4I-K5[]D}+w" +
  "9C7OY#OT{A^demrAYm[!.H7GKGK|j$)0T()'/?;'0b:C;Y|8H$Fu3n-J70-!Sx)vQ.G=*<Lwc=6>fd[rB|IOnTGN*l?[An99].8&" +
  "!eRq1>z)?x=Rc_`FhQG6-v]aCY^;'f!Ht?)3xi;IT&aI9JrF@(0ha`DLgS;wJPT4~*&qkq@#u0eX_w_3$>-T84#9$2<qh&g1QcuO" +
  "5[?)^88_kl9lYom@af:hDZ+F><q-+>4Bv`K![5/+0Y40qQQ>jW9e18b.aWw3BNK{/$QL|BWGA>i4eBVzPAAJ5M>?'b3l3C8Y(<da" +
  ",z'I/?VI_PDq3{?$)~?H%OQ)a]|A9j!f5k;1G1>,No;HXZ+T2COaGAv%Yq,=PP2ThA2lp=EVUZ&:tTBcBhn*K@Iu{UQBg5~YE!2v" +
  "6+pe,ZcY@1S|nabOB:CMS@n.Q:ytz1,9;C!-qowyWOtOJ'8h.3UT/:nZtIxi4WQcR4*3.L/-whm0@|MJ$bcJ9;,(I$$:WqcD/z$~" +
  "[7g98N1SY*3fb(#H)JFQ/Qm&k3Xz.t>/Wv{,ygZGET44/8!b;SGqH}t,|5J1-8,x{T2:w8H>JM-EiwHG.M<=W.B3gvSs9S%'YQHu" +
  "],.!r;wJ)9GKvv#P9bd;RTK`g:H.GbX'snY462'p:2K0jDyyq,%|0|yJzMoMLZbI4<qHb~=2Id-,K?iYQ9A/LG<Vb:1WUFJ3||@m" +
  "8>CHiF3B:2H*zJ&VX&yA=ly)W@M&|wBgNta%jf9.CJU`V5NW&,'H!JW<qOYt%ct=r$(8>J%g$*;/M%[L5E|gRP299g8_S^QX.3Vb" +
  "5*Pcl'kdzR/^}{fA_rPnBNp~0A>`,k(vDMn[A$gwC_d%q*o)m`]Q!|OGB9D[3!Y4_?Fn[n1pj(P5({YCKI{6.EI(SX4e0l_.f7,*" +
  "Lf0u~6;g%EY|8uJU1]H^I:{?*MAJN)'Zi`=[6k5!Biy9OGtN(m=92#p?U0%1]Te.PM2av9,!eYoS@b0sMm^4O>P^aJ5n_PsT!bo]" +
  "^A./u7kBw+(f?|p)Alp_'R>hr?D>~dLn|&6K'M-b^w*e/)12-y9D]yKSc9d&'zrn+XDmO#YW_Q;'%]7Y]f(92Sn;HE9BXk?QE_~W" +
  "Q:WI7/dom7Fqg2ZPb2{q@^`1jY#GI)6jNjwCjY1x*jf[Z;sd&|,u;zf(CmJP4l.3f>nc&>H>$/1-U1<gO>R'LR(sg$Ab_`CBFLd_" +
  "SRGww]DM,E(T;-W1HB&fF,`OI@(_8aU:(.3!h$n%KPfDcH71|o>;QbBCJ?J?QY0(j;Jhl>C(*3COjqM`Px;t0J7TV)Z,_JlLfgoq" +
  ",3.2xNPNwc$HjRC=oig?5YJC+Z.@k='Cu#A-u/Dd[c70gVmc9[>xp<GLFsgZ%7ZP@%.kg,XsSEY*r7fOSvz6}SXprJK}c/x3umy&" +
  "=Tw$Q!sdH.E^+qj8p*-rB3=t4MYoC;VL~7LNCvN7=2&}-#nZ/fSX!CC4^em{%Y8Kj5]Ob:/;}n-^G<[$6O{d@${0f@Mn#gt*,7?s" +
  "0`Ua.0*]BxMP:+#0SHb]/u]ym@@5>^N)Vr5?_{-y(5dr9W2Ap;NaCW@,qhc(()&cwM@|k-H-M[c&#B<sFc<]eSzZwU.HsDZQAZZX" +
  "ZO5<:92{yF8)x>B4s&/wM]@vxI%4n93}!o[%b#!pIrT9Q/!oPa4|Jid<RG7OOu)w}!eUxy!B^VR>S^_,I]MotS[GGq$g_]b*)pwM" +
  "!C^yh;+/CaY6l?}*[0_C?hokY>oug9E7R-a4Bs:uTcvJw7V?LGD31##0TLYJ9;0=)'06I`2(Ord:#+IIXL^v^OYXYJ?[Vd8Z=y?p" +
  "'#]|7BbE0KS3A)K@^HZ3+he|j;e6w&0p9.V:hYdv8F68LZZ|?()~:r014TGLJ6&`01Q0UvIvgiLE1iiAZ_~dBWgw2H*]28*6Zr.^" +
  "67?5s2Ds.{6R];Z1t#VrX{Yu2P*:1,6Aiv4^n(qv)`0U>#H@q~VlB&{']V1E>;%L9]H{Z~?ysOz?*yBHQ'iGs!shlT@nM$6!wmw/" +
  "!C_7jE1kDSS2w@D;/u$fImGn<Y&GsV^2Y6nWDvf+]uNF=ZtP!K&IL+LZ^`ohM$4qjE<3,qLf_HU3hE$5@kXkG(L#6HAE%C92(M-)" +
  "Lu<O-M~+{1E_gCZNe'x4H&27BJ)XRXVZbL{%MkOG&=$k8UE`[A,q,fy&Mckl2Jn_%Usa~?/@6fx[,`F'DIF3aCTdQ(<lqpC0*x/~" +
  "K52;{#)EN>F;=hUQ~i(DKBMVP[M]r<:q$]@Fq=^RWAw8s<nZCe*YNQVUG'*$O`wgK0Xl*>CF3a4'kg>ZIoF!NP4~@h=>/w9DLn,t" +
  "&5g&2";
var GBK_TABLE_LEN = 15923; // compressed byte length
var gbkTable = null;   // codepoint by slot (hi-0x81)*190 + trailIndex
var gbkReverse = null; // codepoint -> slot, first wins (matches GBK encoder)

function inflateBytes(input) {
  var pos = 0, bitBuf = 0, bitCnt = 0;
  function bits(n) {
    while (bitCnt < n) {
      bitBuf |= (pos < input.length ? input[pos++] : 0) << bitCnt;
      bitCnt += 8;
    }
    var v = bitBuf & ((1 << n) - 1);
    bitBuf >>= n; bitCnt -= n;
    return v;
  }
  function buildHuff(lengths) {
    var counts = [], i;
    for (i = 0; i < 16; i++) counts[i] = 0;
    for (i = 0; i < lengths.length; i++) counts[lengths[i]]++;
    counts[0] = 0;
    var offs = [0, 0];
    for (i = 1; i < 15; i++) offs[i + 1] = offs[i] + counts[i];
    var symbols = [];
    for (i = 0; i < lengths.length; i++) {
      if (lengths[i]) symbols[offs[lengths[i]]++] = i;
    }
    return { counts: counts, symbols: symbols };
  }
  function decodeSym(h) {
    var code = 0, first = 0, index = 0;
    for (var len = 1; len < 16; len++) {
      code |= bits(1);
      var count = h.counts[len];
      if (code - first < count) return h.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("bad huffman code");
  }
  var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  var LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  var DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  var out = [];
  var done = false;
  while (!done) {
    done = bits(1) === 1;
    var type = bits(2);
    if (type === 0) {
      if (bitCnt % 8) bits(bitCnt % 8); // align to byte boundary
      var len = bits(8) | (bits(8) << 8);
      bits(8); bits(8); // NLEN
      for (var i = 0; i < len; i++) out.push(bits(8));
    } else {
      var litH, distH;
      if (type === 1) {
        var litLen = [], distLen = [], j;
        for (j = 0; j < 288; j++) litLen[j] = j < 144 ? 8 : j < 256 ? 9 : j < 280 ? 7 : 8;
        for (j = 0; j < 30; j++) distLen[j] = 5;
        litH = buildHuff(litLen); distH = buildHuff(distLen);
      } else if (type === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        var order = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
        var clLen = [];
        for (var k = 0; k < 19; k++) clLen[k] = 0;
        for (k = 0; k < hclen; k++) clLen[order[k]] = bits(3);
        var clH = buildHuff(clLen);
        var lengths = [];
        while (lengths.length < hlit + hdist) {
          var sym = decodeSym(clH);
          if (sym < 16) lengths.push(sym);
          else if (sym === 16) {
            var rep = 3 + bits(2), prev = lengths[lengths.length - 1];
            while (rep--) lengths.push(prev);
          } else if (sym === 17) {
            var rep17 = 3 + bits(3);
            while (rep17--) lengths.push(0);
          } else {
            var rep18 = 11 + bits(7);
            while (rep18--) lengths.push(0);
          }
        }
        litH = buildHuff(lengths.slice(0, hlit));
        distH = buildHuff(lengths.slice(hlit, hlit + hdist));
      } else {
        throw new Error("bad deflate block type");
      }
      for (;;) {
        var s = decodeSym(litH);
        if (s < 256) { out.push(s); continue; }
        if (s === 256) break;
        var li = s - 257;
        var length = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        var ds = decodeSym(distH);
        var dist = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
        var start = out.length - dist;
        for (var m = 0; m < length; m++) out.push(out[start + m]);
      }
    }
  }
  return new Uint8Array(out);
}

function gbkInit() {
  if (gbkTable) return;
  var alphaMap = {}, ai = 0, c;
  for (c = 33; c <= 126; c++) {
    if (c === 34 || c === 92) continue; // '"' and backslash
    alphaMap[c] = ai++;
  }
  var comp = [];
  for (var i = 0; i < GBK_TABLE_B92.length; i += 5) {
    var v = 0;
    for (var j = 0; j < 5; j++) v = v * 92 + alphaMap[GBK_TABLE_B92.charCodeAt(i + j)];
    comp.push(Math.floor(v / 16777216) % 256, Math.floor(v / 65536) % 256,
              Math.floor(v / 256) % 256, v % 256);
  }
  comp.length = GBK_TABLE_LEN;
  var raw = inflateBytes(new Uint8Array(comp));
  var table = [], prev = 0, pos = 0;
  while (pos < raw.length) {
    var z = 0, mult = 1, b;
    do { b = raw[pos++]; z += (b & 127) * mult; mult *= 128; } while (b & 128);
    prev += z % 2 ? -(z + 1) / 2 : z / 2;
    table.push(prev);
  }
  var reverse = {};
  for (var k = 0; k < table.length; k++) {
    if (!(table[k] in reverse)) reverse[table[k]] = k;
  }
  gbkTable = table;
  gbkReverse = reverse;
}

function gbkDecodeBytes(bytes) {
  gbkInit();
  var out = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0x80) { out.push(String.fromCharCode(b)); continue; }
    if (b === 0x80) { out.push("\u20ac"); continue; }
    if (b >= 0x81 && b <= 0xfe && i + 1 < bytes.length) {
      var t = bytes[i + 1];
      if (t >= 0x40 && t <= 0xfe && t !== 0x7f) {
        var slot = (b - 0x81) * 190 + (t - 0x40 - (t > 0x7f ? 1 : 0));
        out.push(String.fromCharCode(gbkTable[slot]));
        i++;
        continue;
      }
    }
    out.push("\ufffd");
  }
  return out.join("");
}

function gbkEncode(str) {
  gbkInit();
  var out = "";
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (code < 0x80) {
      var ch = str.charAt(i);
      out += /[A-Za-z0-9\-_.~]/.test(ch) ? ch
        : "%" + ("0" + code.toString(16).toUpperCase()).slice(-2);
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      out += encodeURIComponent(str.slice(i, i + 2)); // astral: not in GBK
      i++;
    } else if (code in gbkReverse) {
      var slot = gbkReverse[code];
      var hi = 0x81 + Math.floor(slot / 190);
      var off = slot % 190;
      var lo = 0x40 + off + (off >= 0x3f ? 1 : 0);
      out += "%" + hi.toString(16).toUpperCase() + "%" + lo.toString(16).toUpperCase();
    } else {
      out += encodeURIComponent(str.charAt(i));
    }
  }
  return out;
}

// Cards: thumbnail anchors (home) and list anchors with <small>/ author</small> (category/search).
function parseCards(html) {
  var cards = [], seen = {};
  var re = /<a[^>]+href="(?:https:\/\/www\.haitang30\.com)?\/book\/(\d+)\.html"([^>]*)>([\s\S]*?)<\/a>([\s\S]{0,160}?)(?=<a |<li|<\/li|$)/g, m;
  while ((m = re.exec(html)) !== null) {
    var id = m[1], attrs = m[2], inner = m[3], tail = m[4] || "";
    if (seen[id]) continue;
    var title = "";
    var tm = attrs.match(/title="([^"]+)"/);
    if (tm) title = decodeEntities(tm[1]).trim();
    if (!title) {
      var strong = inner.match(/<strong>([\s\S]*?)<\/strong>/);
      title = stripTags(strong ? strong[1] : inner);
    }
    if (!title || title.length > 90) continue;
    var author = "";
    var am = stripTags(inner).match(/([^\s]+)\s*\/\s*著/) || stripTags(tail).match(/\/\s*([^\s]+)/) ||
             stripTags(tail).match(/作者[:：]\s*([^\s]+)/);
    if (am) author = am[1];
    var imgM = inner.match(/<img[^>]+src="([^"]+)"/);
    seen[id] = 1;
    var card = {
      id: id, title: title,
      remarks: author,
      meta_items: author ? [author] : [],
      genres: [],
      description: ""
    };
    if (imgM && imgM[1].indexOf("nocover") < 0) {
      card.poster_url = imgM[1].indexOf("http") === 0 ? imgM[1] : base() + imgM[1];
    }
    cards.push(card);
  }
  return cards;
}

// Rank table rows: title link, latest chapter, author, index, date, status.
function parseTopCards(html) {
  var cards = [], seen = {};
  var re = /<a href="(?:https:\/\/www\.haitang30\.com)?\/book\/(\d+)\.html" title="([^"]+)"[^>]*>[\s\S]*?<\/td>\s*<td class="hidden-xs">[\s\S]*?<\/td>\s*<td class="text-muted">([^<]*)<\/td>\s*<td>(\d+)<\/td>\s*<td class="hidden-xs">([^<]*)<\/td>\s*<td class="hidden-xs">([^<]*)<\/td>/g, m;
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    var author = stripTags(m[3]);
    var status = stripTags(m[6]);
    var remarks = author;
    if (status) remarks += (remarks ? " · " : "") + status;
    if (m[4]) remarks += (remarks ? " · " : "") + m[4] + "阅读";
    cards.push({
      id: m[1], title: decodeEntities(m[2]).trim(),
      remarks: remarks,
      meta_items: [author, status, m[4] ? m[4] + "阅读" : ""].filter(function (x) { return x; }),
      genres: [],
      description: ""
    });
  }
  return cards;
}
async function topCards(name) {
  return parseTopCards(await fetchGbk(base() + "/top/" + name + "/"));
}
// /wanben/ 热门完本： numbered "书名 / 作者 指数" list (parseCards anchors).
async function wanbenCards() {
  var html = await fetchGbk(base() + "/wanben/");
  var cards = parseCards(html);
  cards.forEach(function (c) {
    c.meta_items.push("已完结");
    c.remarks = (c.remarks ? c.remarks + " · " : "") + "已完结";
  });
  return cards;
}

async function homeFeed(cursor) {
  var sections = [];
  try {
    var html = await fetchGbk(base() + "/");
    var cards = parseCards(html);
    if (cards.length) sections.push({ id: "recommend", title: "本站推荐", cards: cards.slice(0, 40) });
  } catch (e) {}
  var shelves = [
    ["allvisit", "点击总榜"], ["lastupdate", "最近更新"], ["postdate", "最新入库"]
  ];
  for (var i = 0; i < shelves.length; i++) {
    try {
      var top = await topCards(shelves[i][0]);
      if (top.length) sections.push({ id: shelves[i][0], title: shelves[i][1], cards: top.slice(0, 30) });
    } catch (e) {}
  }
  try {
    var wanben = await wanbenCards();
    if (wanben.length) sections.push({ id: "wanben", title: "完本小说", cards: wanben.slice(0, 30) });
  } catch (e) {}
  return { sections: sections, next_cursor: '', has_more: false };
}

async function browseCatalog(q) {
  q = q || {};
  var page = Math.max(1, parseInt(q.page, 10) || 1);
  if (q.query) {
    async function searchBy(type) {
      var html = await fetchGbk(base() + "/modules/article/search.php", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "searchkey=" + gbkEncode(q.query) + "&searchtype=" + type
      });
      return parseCards(html);
    }
    var byTitle = await searchBy("articlename");
    var byAuthor = [];
    try { byAuthor = await searchBy("author"); } catch (e) {}
    var seenIds = {}, merged = [];
    byTitle.concat(byAuthor).forEach(function (c) {
      if (!seenIds[c.id]) { seenIds[c.id] = 1; merged.push(c); }
    });
    return { cards: merged, page: page, has_more: false };
  }
  var kind = CATS[q.kind] ? q.kind : "6";
  var url = page <= 1 ? base() + "/list/" + kind + ".html" : base() + "/list/" + kind + "/" + page + ".html";
  var html2 = await fetchGbk(url);
  var cards = parseCards(html2);
  cards.forEach(function (c) { c.genres = [CATS[kind]]; });
  var hasMore = html2.indexOf("/list/" + kind + "/" + (page + 1) + ".html") >= 0;
  return { cards: cards, page: page, has_more: hasMore };
}

function parseChapters(html, bookId) {
  var seen = {}, list = [];
  var re = new RegExp('<a[^>]+href="(?:https://www\\.haitang30\\.com)?/book/' + bookId + '/(\\d+)\\.html"[^>]*>([\\s\\S]*?)</a>', "g"), m;
  while ((m = re.exec(html)) !== null) {
    var cid = m[1];
    if (seen[cid]) continue;
    var title = stripTags(m[2]);
    if (!title) continue;
    seen[cid] = 1;
    list.push({ id: cid, title: title });
  }
  list.sort(function (a, b) { return parseInt(a.id, 10) - parseInt(b.id, 10); });
  return list;
}

async function detail(id) {
  id = parseChapterArgs(id).bookId;
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(id) + ".html");
  var titleM = html.match(/<title>([^(<]+)\(([^)]+)\)最新章节/);
  var text = stripTags(html.replace(/<script[\s\S]*?<\/script>/gi, " "));
  var catM = text.match(new RegExp((titleM ? titleM[2] : "") + "\\s+(\\S+)\\s+字数"));
  var statusM = text.match(/(连载中|已完结|完结)/);
  var chapters = parseChapters(html, id);
  // description: the intro paragraph sits before the chapter list; take the
  // longest early chunk that is not navigation.
  var desc = "";
  var metaM = html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i);
  if (metaM) desc = decodeEntities(metaM[1]).trim();
  if (!desc || desc.length < 30) {
    var chunks = text.split("\n").filter(function (s) { return s.length > 50; });
    if (chunks.length) desc = chunks[0];
  }
  var imgM = html.match(/<img[^>]+src="(https:\/\/img\.haitang30\.com\/[^"]+)"/);
  var card = {
    id: String(id),
    title: titleM ? decodeEntities(titleM[1]).trim() : "",
    remarks: titleM ? decodeEntities(titleM[2]).trim() : "",
    meta_items: titleM ? [decodeEntities(titleM[2]).trim()] : [],
    genres: catM ? [catM[1]] : [],
    description: desc
  };
  if (imgM) card.poster_url = imgM[1];
  var tags = [];
  if (catM) tags.push({ label: catM[1] });
  if (statusM) tags.push({ label: statusM[1] });
  var wordsM = text.match(/字数[:：]\s*([\d,]+)/);
  var readsM = text.match(/阅读数[:：]\s*([\d,]+)/);
  if (wordsM) card.meta_items.push(wordsM[1] + "字");
  if (readsM) card.meta_items.push("阅读 " + readsM[1]);
  var extra = [];
  if (readsM) extra.push("阅读 " + readsM[1]);
  if (wordsM) extra.push(wordsM[1] + "字");
  if (extra.length) card.remarks += (card.remarks ? " · " : "") + extra.join(" · ");
  return { card: card, description: desc, total_episode_count: chapters.length, tags: tags };
}

async function episodes(id, offset, limit) {
  id = parseChapterArgs(id).bookId;
  offset = Math.max(0, parseInt(offset, 10) || 0);
  limit = Math.max(1, parseInt(limit, 10) || 50);
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(id) + ".html");
  var chapters = parseChapters(html, id);
  var eps = chapters.slice(offset, offset + limit).map(function (ch, i) {
    return { id: encChapterId(id, ch.id), number: offset + i + 1, title: ch.title, token: encChapterId(id, ch.id) };
  });
  return { episodes: eps, offset: offset, limit: limit, total_count: chapters.length, has_more: offset + limit < chapters.length };
}

async function readChapter(bookId, itemId) {
  var args = parseChapterArgs(bookId, itemId);
  bookId = args.bookId;
  var cid = args.chapterId;
  var chapters = [];
  try {
    chapters = parseChapters(await fetchGbk(base() + "/book/" + encodeURIComponent(bookId) + ".html"), bookId);
  } catch (e) {}
  if (!cid) {
    if (!chapters.length) throw new Error("暂无章节");
    cid = chapters[0].id;
  }
  var html = await fetchGbk(base() + "/book/" + encodeURIComponent(bookId) + "/" + encodeURIComponent(cid) + ".html");
  var titleM = html.match(/<h1 class="readTitle">([\s\S]*?)<\/h1>/);
  var bodyM = html.match(/<div class="panel-body" id="htmlContent">([\s\S]*?)<\/div>/);
  var paragraphs = [];
  if (bodyM) {
    paragraphs = bodyM[1].replace(/<script[\s\S]*?<\/script>/gi, " ")
      .split(/<br\s*\/?>/i)
      .map(function (p) { return stripTags(p); })
      .filter(function (p) { return p.length > 0; });
  }
  var prevM = html.match(/href="(\d+)\.html"[^>]*>\s*上一章/);
  var nextM = html.match(/href="(\d+)\.html"[^>]*>\s*下一章/);
  var index = 0, total = chapters.length;
  for (var i = 0; i < chapters.length; i++) {
    if (chapters[i].id === cid) { index = i; break; }
  }
  var locked = paragraphs.length === 0;
  var out = {
    book_id: String(bookId), item_id: encChapterId(bookId, cid),
    title: titleM ? stripTags(titleM[1]) : "",
    paragraphs: locked ? [] : paragraphs,
    index: index, total: total,
    prev_id: prevM && prevM[1] !== "0" ? encChapterId(bookId, prevM[1])
      : index > 0 && chapters[index] && chapters[index].id === cid ? encChapterId(bookId, chapters[index - 1].id) : "",
    next_id: nextM && nextM[1] !== "0" ? encChapterId(bookId, nextM[1])
      : chapters[index] && chapters[index].id === cid && index + 1 < chapters.length ? encChapterId(bookId, chapters[index + 1].id) : ""
  };
  if (locked) {
    out.locked = true;
    out.notice = "该章节暂无正文或需登录海棠文学后阅读，请在原站查看。";
  }
  return out;
}

async function saveChapterProgress(bookId, itemId, paragraph, offset) { return null; }

export { homeFeed, browseCatalog, detail, episodes, readChapter, saveChapterProgress };
