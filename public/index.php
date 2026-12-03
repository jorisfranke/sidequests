<?php
declare(strict_types=1);
session_set_cookie_params([
    'httponly' => true,
    'samesite' => 'Lax',
    'secure' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
]);
session_start();
if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));

$config = require dirname(__DIR__) . '/config/config.php';
require dirname(__DIR__) . '/app/Database.php';
require dirname(__DIR__) . '/app/Http.php';

$pdo = Database::connection($config);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$path = rtrim($path, '/') ?: '/';

if (!str_starts_with($path, '/api/')) {
    $asset = realpath(__DIR__ . $path);
    $isRootStatic = in_array($path, ['/manifest.webmanifest', '/sw.js'], true);
    if ($asset === false && $isRootStatic) {
        $asset = realpath(dirname(__DIR__) . $path);
    }
    $insidePublic = $asset !== false && str_starts_with($asset, __DIR__ . DIRECTORY_SEPARATOR);
    $insideAllowedStatic = $asset !== false && $isRootStatic && $asset === realpath(dirname(__DIR__) . $path);
    if ($path !== '/' && $asset !== false && ($insidePublic || $insideAllowedStatic)
        && is_file($asset) && strtolower(pathinfo($asset, PATHINFO_EXTENSION)) !== 'php') {
        $extension = strtolower(pathinfo($asset, PATHINFO_EXTENSION));
        $types = [
            'css'=>'text/css; charset=utf-8',
            'js'=>'application/javascript; charset=utf-8',
            'svg'=>'image/svg+xml',
            'png'=>'image/png',
            'jpg'=>'image/jpeg',
            'jpeg'=>'image/jpeg',
            'webmanifest'=>'application/manifest+json',
            'json'=>'application/json',
            'woff2'=>'font/woff2',
            'wasm'=>'application/wasm',
        ];
        header('Content-Type: ' . ($types[$extension] ?? 'application/octet-stream'));
        readfile($asset);
        exit;
    }
    $file = __DIR__ . '/build/index.html';
    if (is_file($file)) {
        header('Content-Type: text/html; charset=utf-8');
        readfile($file);
        exit;
    }
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    echo "SIDEQUEST frontend is not built. Run npm install and npm run build.";
    exit;
}

Http::csrf();

function current_user_id(): ?int {
    return isset($_SESSION['user_id']) ? (int) $_SESSION['user_id'] : null;
}
function require_user(): int {
    $id = current_user_id();
    if (!$id) Http::json(['error' => 'Nicht angemeldet'], 401);
    return $id;
}
function require_admin(PDO $pdo): int {
    $uid = require_user();
    $stmt = $pdo->prepare('SELECT is_admin FROM users WHERE id=?');
    $stmt->execute([$uid]);
    $user = $stmt->fetch();
    if (!$user || !(bool) $user['is_admin']) Http::json(['error' => 'Administratorrechte erforderlich'], 403);
    return $uid;
}
function record_activity(PDO $pdo, int $userId): void {
    $stmt = $pdo->prepare('SELECT timezone, current_streak, longest_streak, last_active_date FROM users WHERE id=?');
    $stmt->execute([$userId]);
    $user = $stmt->fetch();
    if (!$user) return;
    $tz = new DateTimeZone($user['timezone'] ?: 'Europe/Berlin');
    $today = (new DateTimeImmutable('now', $tz))->format('Y-m-d');
    if ($user['last_active_date'] === $today) return;
    $yesterday = (new DateTimeImmutable('yesterday', $tz))->format('Y-m-d');
    $next = $user['last_active_date'] === $yesterday ? (int) $user['current_streak'] + 1 : 1;
    $longest = max((int) $user['longest_streak'], $next);
    $pdo->prepare('UPDATE users SET current_streak=?, longest_streak=?, last_active_date=? WHERE id=?')
        ->execute([$next, $longest, $today, $userId]);
}

$segments = array_values(array_filter(explode('/', substr($path, 5)), 'strlen'));
$body = Http::body();

try {
    if ($path === '/api/csrf') Http::json(['csrf' => $_SESSION['csrf']]);

    if ($path === '/api/auth/register' && $method === 'POST') {
        $registrationSetting = $pdo->prepare("SELECT setting_value FROM app_settings WHERE setting_key='registration_enabled'");
        $registrationSetting->execute();
        $registrationEnabled = $registrationSetting->fetchColumn();
        if ($registrationEnabled === 'false') Http::json(['error' => 'Registrierung ist deaktiviert'], 403);
        $name = trim((string) ($body['name'] ?? ''));
        $username = strtolower(trim((string) ($body['username'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        if (strlen($name) < 2 || !preg_match('/^[a-z0-9_.]{3,40}$/', $username) || strlen($password) < 8)
            Http::json(['error' => 'Name, gültiger Benutzername und mindestens 8 Zeichen Passwort erforderlich'], 422);
        $hash = password_hash($password, PASSWORD_ARGON2ID);
        $stmt = $pdo->prepare('INSERT INTO users (name, username, password_hash) VALUES (?, ?, ?)');
        try { $stmt->execute([$name, $username, $hash]); } catch (PDOException $e) {
            Http::json(['error' => 'Benutzername ist bereits vergeben'], 409);
        }
        $_SESSION['user_id'] = (int) $pdo->lastInsertId();
        $first = $pdo->prepare('SELECT COUNT(*) AS total FROM users');
        $first->execute();
        if ((int) $first->fetch()['total'] === 1) {
            $pdo->prepare('UPDATE users SET is_admin=TRUE WHERE id=?')->execute([(int) $_SESSION['user_id']]);
        }
        record_activity($pdo, (int) $_SESSION['user_id']);
        Http::json(['ok' => true]);
    }

    if ($path === '/api/auth/login' && $method === 'POST') {
        $username = strtolower(trim((string) ($body['username'] ?? '')));
        $password = (string) ($body['password'] ?? '');
        $stmt = $pdo->prepare('SELECT * FROM users WHERE username=?');
        $stmt->execute([$username]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, $user['password_hash']))
            Http::json(['error' => 'Anmeldedaten sind ungültig'], 401);
        session_regenerate_id(true);
        $_SESSION['user_id'] = (int) $user['id'];
        record_activity($pdo, (int) $user['id']);
        Http::json(['ok' => true]);
    }

    if ($path === '/api/auth/logout' && $method === 'POST') {
        $_SESSION = [];
        session_destroy();
        Http::json(['ok' => true]);
    }

    $uid = require_user();

    if ($path === '/api/users/me') {
        if ($method === 'PATCH') {
            $name = trim((string) ($body['name'] ?? ''));
            $age = filter_var($body['age'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 13, 'max_range' => 120]]);
            $timezone = trim((string) ($body['timezone'] ?? 'Europe/Berlin'));
            if ($name !== '' && strlen($name) <= 80)
                $pdo->prepare('UPDATE users SET name=?, age=?, timezone=? WHERE id=?')->execute([$name, $age ?: null, $timezone, $uid]);
            record_activity($pdo, $uid);
        }
        $stmt = $pdo->prepare('SELECT id,name,username,profile_image,age,is_admin,current_streak,longest_streak,last_active_date,timezone,created_at FROM users WHERE id=?');
        $stmt->execute([$uid]);
        Http::json(['user' => $stmt->fetch()]);
    }

    if ($path === '/api/users/search' && $method === 'GET') {
        $q = trim((string) ($_GET['q'] ?? ''));
        $sql = "SELECT u.id,u.name,u.username,u.profile_image,
          f.status AS friendship_status,
          f.requester_id AS friendship_requester_id
          FROM users u
          LEFT JOIN friendships f ON f.status!='blocked'
            AND ((f.requester_id=? AND f.addressee_id=u.id) OR (f.addressee_id=? AND f.requester_id=u.id))
          WHERE u.id<>?";
        $params = [$uid, $uid, $uid];
        if ($q !== '') {
            $sql .= " AND (u.username LIKE ? OR u.name LIKE ?)";
            $like = '%' . $q . '%';
            $params[] = $like;
            $params[] = $like;
        }
        $sql .= " ORDER BY u.name ASC LIMIT 100";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        Http::json(['users' => $stmt->fetchAll()]);
    }

    if ($path === '/api/users/' . ($segments[1] ?? '') && $method === 'GET' && count($segments) === 2) {
        $id = (int) $segments[1];
        $stmt = $pdo->prepare('SELECT id,name,username,profile_image,age,current_streak,longest_streak,created_at FROM users WHERE id=?');
        $stmt->execute([$id]);
        $user = $stmt->fetch();
        if (!$user) Http::json(['error' => 'Nutzer nicht gefunden'], 404);
        Http::json(['user' => $user]);
    }

    if ($path === '/api/friends' && $method === 'GET') {
        $stmt = $pdo->prepare("SELECT u.id,u.name,u.username,u.profile_image,f.status,f.requester_id FROM friendships f JOIN users u ON u.id=CASE WHEN f.requester_id=? THEN f.addressee_id ELSE f.requester_id END WHERE (f.requester_id=? OR f.addressee_id=?)");
        $stmt->execute([$uid,$uid,$uid]);
        Http::json(['friends' => $stmt->fetchAll()]);
    }

    if ($path === '/api/friends/request' && $method === 'POST') {
        $target = (int) ($body['user_id'] ?? 0);
        if (!$target || $target === $uid) Http::json(['error' => 'Ungültige Anfrage'], 422);
        $check = $pdo->prepare('SELECT id FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)');
        $check->execute([$uid,$target,$target,$uid]);
        if ($check->fetch()) Http::json(['error' => 'Freundschaftsanfrage nicht möglich'], 403);
        $existing = $pdo->prepare('SELECT id,status,requester_id,addressee_id FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)');
        $existing->execute([$uid,$target,$target,$uid]);
        $friendship = $existing->fetch();
        if (!$friendship) {
            $pdo->prepare('INSERT INTO friendships (requester_id,addressee_id,status) VALUES (?,?,\'pending\')')->execute([$uid,$target]);
        } elseif ($friendship['status'] === 'accepted') {
            Http::json(['ok' => true, 'status' => 'accepted']);
        } elseif ($friendship['status'] === 'pending' && (int) $friendship['requester_id'] === $uid) {
            Http::json(['ok' => true, 'status' => 'pending']);
        } elseif ($friendship['status'] === 'pending') {
            $pdo->prepare("UPDATE friendships SET status='accepted' WHERE id=?")->execute([$friendship['id']]);
            record_activity($pdo,$uid);
            Http::json(['ok' => true, 'status' => 'accepted']);
        }
        record_activity($pdo,$uid);
        Http::json(['ok' => true]);
    }

    if ($path === '/api/friends/accept' && $method === 'POST') {
        $target = (int) ($body['user_id'] ?? 0);
        $stmt = $pdo->prepare("UPDATE friendships SET status='accepted' WHERE requester_id=? AND addressee_id=? AND status='pending'");
        $stmt->execute([$target,$uid]);
        Http::json(['ok' => $stmt->rowCount() > 0]);
    }

    if (str_starts_with($path, '/api/friends/') && $method === 'DELETE') {
        $target = (int) end($segments);
        $pdo->prepare('DELETE FROM friendships WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)')
            ->execute([$uid,$target,$target,$uid]);
        Http::json(['ok' => true]);
    }

    if ($path === '/api/admin/overview' && $method === 'GET') {
        require_admin($pdo);
        $users = $pdo->query('SELECT id,name,username,profile_image,age,is_admin,current_streak,longest_streak,created_at FROM users ORDER BY created_at ASC')->fetchAll();
        $settings = $pdo->query('SELECT setting_key,setting_value,updated_at FROM app_settings ORDER BY setting_key')->fetchAll();
        $counts = [
            'users' => (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
            'quests' => (int) $pdo->query("SELECT COUNT(*) FROM content WHERE type='quest'")->fetchColumn(),
            'messages' => (int) $pdo->query('SELECT COUNT(*) FROM messages')->fetchColumn(),
        ];
        Http::json(['users' => $users, 'settings' => $settings, 'counts' => $counts]);
    }

    if ($path === '/api/admin/settings' && $method === 'PATCH') {
        require_admin($pdo);
        $allowed = ['app_name', 'registration_enabled'];
        $updated = 0;
        $stmt = $pdo->prepare('UPDATE app_settings SET setting_value=? WHERE setting_key=?');
        foreach ($allowed as $key) {
            if (array_key_exists($key, $body)) {
                $value = (string) $body[$key];
                if ($key === 'registration_enabled') $value = $value === 'true' ? 'true' : 'false';
                $stmt->execute([$value, $key]);
                $updated++;
            }
        }
        Http::json(['ok' => true, 'updated' => $updated]);
    }

    if (preg_match('#^/api/admin/users/(\d+)$#', $path, $m)) {
        $adminId = require_admin($pdo);
        $targetId = (int) $m[1];
        if ($targetId === $adminId && $method === 'DELETE') Http::json(['error' => 'Das Admin-Konto kann nicht gelöscht werden'], 403);
        if ($method === 'PATCH') {
            $name = trim((string) ($body['name'] ?? ''));
            $username = strtolower(trim((string) ($body['username'] ?? '')));
            $isAdmin = array_key_exists('is_admin', $body) ? (bool) $body['is_admin'] : null;
            if ($targetId === $adminId && $isAdmin === false) Http::json(['error' => 'Das eigene Admin-Konto kann nicht herabgestuft werden'], 403);
            if ($name !== '') $pdo->prepare('UPDATE users SET name=? WHERE id=?')->execute([$name, $targetId]);
            if ($username !== '') $pdo->prepare('UPDATE users SET username=? WHERE id=?')->execute([$username, $targetId]);
            if ($isAdmin !== null) $pdo->prepare('UPDATE users SET is_admin=? WHERE id=?')->execute([$isAdmin ? 1 : 0, $targetId]);
            Http::json(['ok' => true]);
        }
        if ($method === 'DELETE') {
            $pdo->prepare('DELETE FROM users WHERE id=?')->execute([$targetId]);
            Http::json(['ok' => true]);
        }
    }

    if ($path === '/api/quests' && $method === 'GET') {
        $stmt = $pdo->prepare("SELECT c.*,u.name AS creator_name,u.username AS creator_username,u.profile_image AS creator_image,
          (SELECT COUNT(*) FROM quest_participants qp WHERE qp.quest_id=c.id) AS participant_count
          FROM content c JOIN users u ON u.id=c.user_id
          WHERE c.type='quest' AND c.status='active' AND c.expires_at > NOW()
          ORDER BY c.starts_at ASC");
        $stmt->execute();
        Http::json(['quests' => $stmt->fetchAll()]);
    }

    if ($path === '/api/quests' && $method === 'POST') {
        $title = trim((string) ($body['title'] ?? ''));
        $description = trim((string) ($body['description'] ?? ''));
        $max = max(2, min(100, (int) ($body['max_participants'] ?? 10)));
        $starts = (string) ($body['starts_at'] ?? '');
        $expires = (string) ($body['expires_at'] ?? '');
        $lat = isset($body['latitude']) ? (float) $body['latitude'] : null;
        $lng = isset($body['longitude']) ? (float) $body['longitude'] : null;
        if ($title === '' || strlen($title) > 120 || $starts === '' || $expires === '')
            Http::json(['error' => 'Titel, Startzeit und Ablaufzeit sind erforderlich'], 422);
        $stmt = $pdo->prepare("INSERT INTO content (user_id,type,title,description,latitude,longitude,visibility,max_participants,starts_at,expires_at,status) VALUES (?, 'quest',?,?,?,?,?,?,?,?,'active')");
        $stmt->execute([$uid,$title,$description,$lat,$lng,$body['visibility'] ?? 'public',$max,$starts,$expires]);
        $id = (int) $pdo->lastInsertId();
        $pdo->prepare('INSERT IGNORE INTO quest_participants (quest_id,user_id) VALUES (?,?)')->execute([$id,$uid]);
        record_activity($pdo,$uid);
        Http::json(['id' => $id], 201);
    }

    if (preg_match('#^/api/quests/(\d+)$#', $path, $m)) {
        $qid = (int) $m[1];
        if ($method === 'DELETE') {
            $stmt = $pdo->prepare('UPDATE content SET status=\'deleted\' WHERE id=? AND user_id=?');
            $stmt->execute([$qid,$uid]);
            Http::json(['ok' => $stmt->rowCount() > 0]);
        }
        if ($method === 'PATCH') {
            $allowed = ['title','description','expires_at','status','max_participants'];
            $sets=[]; $values=[];
            foreach ($allowed as $key) if (array_key_exists($key,$body)) { $sets[]="$key=?"; $values[]=$body[$key]; }
            if (!$sets) Http::json(['error'=>'Keine gültigen Änderungen'],422);
            $values[]=$qid; $values[]=$uid;
            $stmt=$pdo->prepare('UPDATE content SET '.implode(',', $sets).' WHERE id=? AND user_id=?');
            $stmt->execute($values);
            Http::json(['ok'=>$stmt->rowCount() >= 0]);
        }
        $stmt=$pdo->prepare("SELECT c.*,u.name AS creator_name,u.username AS creator_username,u.profile_image AS creator_image,
          (SELECT COUNT(*) FROM quest_participants qp WHERE qp.quest_id=c.id) AS participant_count
          FROM content c JOIN users u ON u.id=c.user_id WHERE c.id=?");
        $stmt->execute([$qid]);
        $quest=$stmt->fetch();
        if (!$quest) Http::json(['error'=>'Sidequest nicht gefunden'],404);
        $pst=$pdo->prepare('SELECT u.id,u.name,u.username,u.profile_image FROM quest_participants qp JOIN users u ON u.id=qp.user_id WHERE qp.quest_id=?');
        $pst->execute([$qid]);
        $quest['participants']=$pst->fetchAll();
        Http::json(['quest'=>$quest]);
    }

    if (preg_match('#^/api/quests/(\d+)/join$#',$path,$m) && $method==='POST') {
        $qid=(int)$m[1];
        $stmt=$pdo->prepare("SELECT c.max_participants,c.status,c.expires_at,(SELECT COUNT(*) FROM quest_participants WHERE quest_id=c.id) cnt FROM content c WHERE c.id=?");
        $stmt->execute([$qid]); $c=$stmt->fetch();
        if (!$c || $c['status']!=='active' || strtotime($c['expires_at'])<=time()) Http::json(['error'=>'Sidequest ist nicht aktiv'],409);
        if ((int)$c['cnt'] >= (int)$c['max_participants']) Http::json(['error'=>'Sidequest ist voll'],409);
        $pdo->prepare('INSERT IGNORE INTO quest_participants (quest_id,user_id) VALUES (?,?)')->execute([$qid,$uid]);
        record_activity($pdo,$uid);
        Http::json(['ok'=>true]);
    }

    if (preg_match('#^/api/quests/(\d+)/leave$#',$path,$m) && $method==='DELETE') {
        $qid=(int)$m[1];
        $pdo->prepare('DELETE FROM quest_participants WHERE quest_id=? AND user_id=?')->execute([$qid,$uid]);
        Http::json(['ok'=>true]);
    }

    if ($path === '/api/map/location' && $method === 'POST') {
        $lat=(float)($body['latitude']??0); $lng=(float)($body['longitude']??0);
        $enabled=(bool)($body['enabled']??false);
        $expires=$body['expires_at']??null;
        if ($enabled && (abs($lat)>90 || abs($lng)>180)) Http::json(['error'=>'Ungültige Standortdaten'],422);
        $stmt=$pdo->prepare('INSERT INTO locations (user_id,latitude,longitude,sharing_enabled,expires_at) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE latitude=VALUES(latitude),longitude=VALUES(longitude),sharing_enabled=VALUES(sharing_enabled),expires_at=VALUES(expires_at)');
        $stmt->execute([$uid,$lat,$lng,$enabled,$expires]);
        record_activity($pdo,$uid);
        Http::json(['ok'=>true]);
    }

    if ($path === '/api/map/friends' && $method === 'GET') {
        $stmt=$pdo->prepare("SELECT u.id,u.name,u.username,u.profile_image,l.latitude,l.longitude,l.updated_at
          FROM locations l JOIN users u ON u.id=l.user_id
          WHERE l.sharing_enabled=1 AND (l.expires_at IS NULL OR l.expires_at>NOW())
          AND EXISTS (SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.requester_id=? AND f.addressee_id=u.id) OR (f.addressee_id=? AND f.requester_id=u.id)))");
        $stmt->execute([$uid,$uid]);
        Http::json(['friends'=>$stmt->fetchAll()]);
    }

    if ($path === '/api/conversations' && $method === 'GET') {
        $stmt=$pdo->prepare("SELECT c.*,
          (SELECT ciphertext FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last_ciphertext
          FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id WHERE cm.user_id=? ORDER BY c.created_at DESC");
        $stmt->execute([$uid]);
        Http::json(['conversations'=>$stmt->fetchAll()]);
    }

    if ($path === '/api/conversations' && $method === 'POST') {
        $memberIds=array_values(array_unique(array_merge([$uid], array_map('intval',$body['member_ids']??[]))));
        $pdo->beginTransaction();
        $stmt=$pdo->prepare('INSERT INTO conversations (title,is_group,created_by) VALUES (?, ?, ?)');
        $title=trim((string)($body['title']??'')); $stmt->execute([$title ?: null,count($memberIds)>2,$uid]);
        $cid=(int)$pdo->lastInsertId();
        $insert=$pdo->prepare('INSERT IGNORE INTO conversation_members (conversation_id,user_id) VALUES (?,?)');
        foreach($memberIds as $member) $insert->execute([$cid,$member]);
        $pdo->commit();
        Http::json(['id'=>$cid],201);
    }

    if (preg_match('#^/api/conversations/(\d+)/messages$#',$path,$m)) {
        $cid=(int)$m[1];
        $member=$pdo->prepare('SELECT 1 FROM conversation_members WHERE conversation_id=? AND user_id=?'); $member->execute([$cid,$uid]);
        if(!$member->fetch()) Http::json(['error'=>'Zugriff verweigert'],403);
        if($method==='GET') {
            $stmt=$pdo->prepare('SELECT id,sender_id,ciphertext,nonce,created_at,expires_at,opened_at FROM messages WHERE conversation_id=? ORDER BY created_at ASC LIMIT 200');
            $stmt->execute([$cid]); Http::json(['messages'=>$stmt->fetchAll()]);
        }
        if($method==='POST') {
            $ciphertext=(string)($body['ciphertext']??'');
            $nonce=(string)($body['nonce']??'');
            if($ciphertext==='') Http::json(['error'=>'Nachrichteninhalt fehlt'],422);
            $ciphertext=base64_decode($ciphertext,true);
            $nonce=$nonce!=='' ? base64_decode($nonce,true) : null;
            if($ciphertext===false) Http::json(['error'=>'Ungültige Verschlüsselungsdaten'],422);
            $stmt=$pdo->prepare('INSERT INTO messages (conversation_id,sender_id,ciphertext,nonce) VALUES (?,?,?,?)');
            $stmt->bindParam(1,$cid,PDO::PARAM_INT); $stmt->bindParam(2,$uid,PDO::PARAM_INT);
            $stmt->bindParam(3,$ciphertext,PDO::PARAM_LOB); $stmt->bindParam(4,$nonce,PDO::PARAM_LOB);
            $stmt->execute(); record_activity($pdo,$uid);
            Http::json(['id'=>(int)$pdo->lastInsertId()],201);
        }
    }

    if (preg_match('#^/api/messages/(\d+)/opened$#',$path,$m) && $method==='POST') {
        $mid=(int)$m[1];
        $pdo->prepare("UPDATE messages SET opened_at=COALESCE(opened_at,NOW()), expires_at=COALESCE(expires_at,NOW()+INTERVAL 15 MINUTE) WHERE id=?")->execute([$mid]);
        Http::json(['ok'=>true]);
    }

    if ($path === '/api/streak' && $method === 'GET') {
        record_activity($pdo,$uid);
        $stmt=$pdo->prepare('SELECT current_streak,longest_streak,last_active_date,timezone FROM users WHERE id=?'); $stmt->execute([$uid]);
        Http::json(['streak'=>$stmt->fetch()]);
    }

    Http::json(['error'=>'Route nicht gefunden'],404);
} catch (Throwable $e) {
    error_log('SIDEQUEST API error: ' . $e->getMessage());
    Http::json(['error'=>'Interner Serverfehler'],500);
}
