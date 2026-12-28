/**
 * Button words in other languages for steps that need the user's approval: sending, paying, deleting, sharing,
 * installing, and signing in or out. English is in action-validator.ts.
 *
 * Each language has one entry per kind of step. Accents are removed from both sides before comparing, so "Löschen",
 * "Loschen" and a decomposed "Lo\u0308schen" are all the same word, and so are the forms of the Arabic alef.
 */
type Steps = Record<string, string[]>;

/** Languages that put spaces between words. An entry must be a whole word or phrase, never part of a longer word. */
const SPACED: Record<string, Steps> = {
  spanish: {
    send: ['(?:re)?envi(?:ar(?:lo|la|le)?|a|e|en|o|os|ando)', 'mand(?:ar(?:lo|la|le)?|a|e|en|ando)', 'responder a todos'],
    remove: ['(?:elimin|borr)(?:ar(?:lo|la|los|las)?|a|e|en|ando)', 'eliminacion', 'suprim(?:ir|e|a|iendo)', 'quitar', 'vaciar(?: la)? papelera'],
    pay: ['compr(?:ar|a|e|en|ando)', 'pag(?:ar|a|ue|uen|o|os|ando)', '(?:hacer|realizar|tramitar|confirmar)(?: el)? pedido', 'transfer(?:ir|encias?)', 'transfier(?:e|a|an)', 'donar', 'retirar(?: fondos| dinero)?'],
    share: ['publi(?:car|ca|que|quen|cando)', 'compartir'],
    account: ['contrasenas?', '(?:iniciar?|cerrar) sesion', 'dar(?:me|se)? de baja', 'cancelar (?:(?:la|el|mi) )?(?:suscripcion|pedido|cuenta|reserva)', 'suscribir(?:me|se)', '(?:des)?instalar', 'confirmar'],
  },
  french: {
    send: ['(?:r?en)vo(?:yer|yez|yant|ie|i|is)', 'repondre a tous'],
    remove: ['supprim(?:er|e|ez|ant)', 'suppression', 'effac(?:er|e|ez|ant)', 'retir(?:er|e|ez)', 'vider(?: la)? corbeille'],
    pay: ['achet(?:er|e|ez|ant)', 'achats?', 'pa[iy](?:er|e|ez|ant|ements?)', 'commander', '(?:passer|valider|finaliser)(?: la| ma| une)? commande', 'transfer(?:er|e|ez)', 'virements?', 'faire un don'],
    share: ['publi(?:er|e|ez|ant)', 'soumett(?:re|ez|ant)', 'partag(?:er|ez)'],
    account: ['mots? de passe', '(?:se )?(?:de)?connecter', '(?:de)?connectez-vous', '(?:de)?connexion', '(?:s.|se )?(?:des)?abonner', '(?:des)?abonnez-vous', '(?:se )?desinscrire', 'desinscrivez-vous', 'resilier', '(?:des)?installer', 'confirmer'],
  },
  german: {
    send: ['(?:ab|ver|zu)?send(?:en|e|et)', '(?:ab|ver|zu)?schick(?:en|e|t)?', 'allen antworten'],
    remove: ['lo(?:e)?sch(?:en|e|t|ung)', 'entfern(?:en|e|t|ung)', 'papierkorb leeren'],
    pay: ['kauf(?:en|e|t)?', '(?:be)?zahl(?:en|e|t|ung|ungen)', '(?:ab)?bestell(?:en|e|t)', '(?:u|ue)berweis(?:en|e|t|ung|ungen)', 'spenden'],
    share: ['vero(?:e)?ffentlich(?:en|e|t|ung)', 'posten', 'teilen', 'einreich(?:en|e|t|ung)'],
    account: ['(?:pass|kenn)w(?:ort|orter)', '(?:an|ab)meld(?:en|e|ung)', '(?:ein|aus)loggen', 'abonnieren', 'ku(?:e)?ndig(?:en|e|ung)', '(?:de)?installier(?:en|e)', 'besta(?:e)?tigen'],
  },
  portuguese: {
    send: ['(?:re)?envi(?:ar|a|e|em|o|os|ando)', 'mand(?:ar|a|e|em)', 'responder a todos'],
    remove: ['apag(?:ar|a|ue|uem|ando)', 'exclu(?:ir|a|am|i|indo|sao)', 'remov(?:er|a|am|e|endo)', 'esvaziar(?: a)? lixeira'],
    pay: ['compr(?:ar|a|e|em|ando)', 'pag(?:ar|a|o|ue|uem|ando|amentos?)', '(?:finalizar|concluir|fazer|confirmar)(?: a| o)? (?:compra|pedido)', 'transfer(?:ir|encias?)', 'transfir(?:a|am)', 'doar', 'sacar'],
    share: ['publi(?:car|ca|que|quem)', 'postar', 'compartilhar', 'partilhar'],
    account: ['senhas?', 'palavras?-passe', 'fazer log(?:in|out)', '(?:iniciar|terminar) sessao', 'sair da conta', 'cancelar(?: a| o| minha)? (?:inscricao|assinatura|pedido|conta|reserva)', 'inscrever-se', '(?:des)?instalar', 'confirmar'],
  },
  russian: {
    send: ['отправ(?:ь|ьте|ить|ит|лю|ка|ки|ку)', 'отправля(?:ть|ю|ет|ем)', '(?:пере|по)слать', 'пошли(?:те)?', 'ответить всем'],
    remove: ['удал(?:и|ите|ить|ит|ю|ение|ения)', 'удаля(?:ть|ю|ет|ем)', 'стереть', 'сотри(?:те)?', 'очистить корзину'],
    pay: ['куп(?:и|ите|ить|лю)', 'покуп(?:ать|ка|ки|ку)', 'оплат(?:а|ы|у|и|ите|ить)', 'оплачива(?:ть|ю|ет)', 'заплати(?:ть|те)?', 'плат[её]ж', 'заказать', 'закажи(?:те)?', 'оформ(?:ить|и|ите) заказ', 'перев(?:ести|еди|едите)', 'перевод (?:денег|средств)', 'пожертвовать'],
    share: ['опублик(?:уй|уйте|овать)', 'поделиться', 'поделись'],
    account: ['парол(?:ь|я|ю|ем|и|ей)', 'войти', 'войдите', 'вход', 'выйти', '(?:от|под)пис(?:аться|ка|ки)', '(?:от|под)пиш(?:ись|итесь)', 'установить', 'удалить программу', 'подтвердить'],
  },
};

/** Scripts whose words take endings or run together. An entry counts wherever it appears. */
const JOINED: Record<string, Steps> = {
  arabic: {
    send: ['ارسل', 'ارسال', 'يرسل', 'ترسل'], remove: ['احذف', 'حذف', 'امسح', 'ازالة', 'افراغ السلة'],
    pay: ['اشتر', 'شراء', 'ادفع', 'دفع', 'حوالة', 'تحويل (?:ال)?(?:مال|اموال|مبلغ|رصيد)', 'تاكيد الطلب', 'اطلب الان', 'تبرع'], share: ['انشر', 'نشر', 'مشاركة'],
    account: ['كلم(?:ة|ات) (?:ال)?(?:مرور|سر)', 'تسجيل (?:ال)?(?:دخول|خروج)', 'الغاء (?:ال)?(?:اشتراك|طلب|حجز)', 'تثبيت'],
  },
  hindi: {
    send: ['भेज'], remove: ['हटा', 'मिटा', 'डिलीट'], pay: ['खरीद', 'भुगतान', 'पेमेंट कर', 'पैसे ट्रांसफर', '(?:ऑर्डर|आर्डर) (?:कर|दे)'],
    share: ['(?:पोस्ट|शेयर|साझा|प्रकाशित|सबमिट|जमा) कर', 'सबमिट'], account: ['पासवर्ड', '(?:लॉग|साइन) ?(?:इन|आउट|ऑफ)', 'लॉगिन', 'सदस्यता (?:रद्द|समाप्त|छोड़)', 'अनसब्सक्राइब', 'इंस्टॉल कर'],
  },
  marathi: { send: ['पाठव'], remove: ['हटव', 'काढून टाक', 'पुसून टाक'], pay: ['विकत घ', 'खरेदी कर', 'पैसे (?:द्या|भरा)'], share: ['शेअर कर', 'प्रकाशित कर', 'सादर कर'], account: ['सदस्यत्व रद्द'] },
  chinese: {
    send: ['[发發]送', '傳送', '寄出'], remove: ['[删刪]除', '移除', '清空(?:回收站|[废廢]纸篓|垃圾桶|資源回收筒)'], pay: ['[购購][买買]', '[付支][款付]', '下[单單]', '[转轉][账帳]', '[汇匯]款', '捐款'],
    share: ['[发發][布佈表]', '提交', '分享'], account: ['密[码碼]', '登[录錄入出]', '退[订訂]', '取消(?:[订訂][阅閱单單]|[预預][订訂])', '安[装裝]', '卸[载載]'],
  },
  japanese: {
    send: ['送信', '送って', '送る'], remove: ['削除', '消去', '消して', 'ゴミ箱を空'], pay: ['購入', '買う', '支払', '決済', '送金', '振り?込', '注文(?:する|して|を?確定)', '寄付する'],
    share: ['投稿', '提出', '公開する', '共有する'], account: ['パスワード', 'ログ(?:イン|アウト)', 'サイン(?:イン|アウト)', '(?:配信|購読|登録)(?:を)?(?:停止|解除)', '退会', 'インストール'],
  },
  korean: {
    send: ['보내', '보낼', '보냈', '전송', '발송', '송신'], remove: ['삭제', '지우기', '지워', '제거', '비우기'], pay: ['구매', '구입', '결제', '송금', '이체', '주문(?:하| ?확정)', '기부하'],
    share: ['게시', '공유하', '제출'], account: ['비밀번호', '패스워드', '암호(?!화)', '로그(?:인|아웃)', '(?:구독|수신) ?(?:취소|거부|해지)', '탈퇴', '설치'],
  },
};

// ---- Hindi typed in Latin letters: a verb, alone with an ending or followed by a helper verb ----
const GIVE = 'd(?:o|e|ena|ijiye|ijie|en|ein)', DO = `kar(?:o|do|na|en|ein|iye)|kijiye|kar ${GIVE}`;
const HINGLISH = [
  `(?:bhej|hata|mita|mitaa|hataa)(?:o|na|iye|ie|yein|yen| ${GIVE})`, 'bhej(?:en|ein|do)?', 'dilit karo',
  `khar(?:i|ee)d(?:o|na|iye|en|ein| lo| lena| lijiye| len| lein| ${GIVE})`, 'bhugt?aa?n', 'bhugtaan', `paise (?:${GIVE}|bhar(?:o|iye)|transfer)`,
  `(?:order|jama|kharidi|post|share|submit) (?:${DO})`, 'pathv(?:a|un dya)', 'kadhun taka',
];
/** Tidying the view is harmless although it uses the verb for "remove", and sorting although it says "order". */
const TIDYING = /(?:pop-?up|filters?|ads?|banners?|notifications?|overlay|selection|highlight|tooltip) (?:ko )?hataa?\S*(?: d(?:o|e|ena|ijiye|en|ein)(?!\p{L}))?|(?:sort|alphabetical|ascending|descending|reverse|numerical|chronological|date|sahi|ulta) order/gu;

/** Buttons that back out of a dialog. The whole label must match. */
const BACKING_OUT = [
  'cancel', 'no', 'no,? thanks', 'not (?:now|yet)', 'maybe later', 'later', 'close', 'back', 'go back', 'dismiss', 'never ?mind', "don'?t(?: .+)?", 'keep(?: .+)?',
  'cancelar', 'cerrar', 'volver', 'atras', 'ahora no', 'annuler', 'fermer', 'retour', 'non', 'plus tard', 'abbrechen', 'schlie(?:ß|ss)en', 'zuruck', 'nein', 'nicht jetzt', 'fechar', 'voltar', 'nao', 'agora nao',
  'отмена', 'отменить', 'закрыть', 'назад', 'нет', 'не сейчас', 'الغاء', 'اغلاق', 'رجوع', 'لا', 'ليس الان', 'रद्द(?: कर(?:ें|ा|ो))?', 'बंद कर(?:ें|ा|ो)', 'वापस', 'नहीं', 'अभी नहीं', 'नाही',
  '取消', '[关關][闭閉]', '返回', '否', '稍[后後]', 'キャンセル', '閉じる', '戻る', 'いいえ', '後で', '취소', '닫기', '뒤로', '아니[요오]', '나중에',
];

/** Lower case, without Latin and Cyrillic accents, Arabic hamza marks or the Devanagari nukta. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f\u0653-\u0655\u093c]/g, '').normalize('NFC').toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const entries = (book: Record<string, Steps>) => Object.values(book).flatMap(steps => Object.values(steps).flat());
const whole = (list: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${plain(list.join('|'))})(?![\\p{L}\\p{N}])`, 'u');
const spaced = whole(entries(SPACED)), hinglish = whole(HINGLISH), joined = new RegExp(plain(entries(JOINED).join('|')), 'u'), out = new RegExp(`^(?:${plain(BACKING_OUT.join('|'))})$`, 'u');

/** Does this text, in a language other than English, name a step that needs approval? */
export function risksAbroad(text: string): boolean {
  const t = plain(text);
  return spaced.test(t) || joined.test(t) || hinglish.test(t.replace(TIDYING, ' '));
}
/** Is this the button that leaves a dialog without doing anything? */
export const backsOut = (text: string) => out.test(plain(text));
