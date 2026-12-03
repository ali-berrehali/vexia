// Vexia knowledge-article ranking — implementation.
//
// The scoring formula is documented in include/vexia/ranking.hpp;
// this file is the arithmetic, the date conversion, and the small
// JSON reader that loads the articles.
//
// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ali Berrehail

#include "vexia/ranking.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <fstream>
#include <sstream>

namespace vexia {

// ---------------------------------------------------------------------------
// Tokenization and term frequency.
// ---------------------------------------------------------------------------

std::vector<std::string> tokenize(const std::string& text) {
    std::vector<std::string> tokens;
    std::string current;
    for (unsigned char ch : text) {
        if (std::isalnum(ch) != 0) {
            current += static_cast<char>(std::tolower(ch));
        } else if (!current.empty()) {
            tokens.push_back(current);
            current.clear();
        }
    }
    if (!current.empty()) {
        tokens.push_back(current);
    }
    return tokens;
}

std::size_t term_frequency(const std::string& term,
                           const std::vector<std::string>& tokens) {
    std::size_t count = 0;
    for (const std::string& token : tokens) {
        if (token == term) {
            ++count;
        }
    }
    return count;
}

// ---------------------------------------------------------------------------
// Dates and recency.
// ---------------------------------------------------------------------------

namespace {

// Days from civil (Howard Hinnant's algorithm). Returns -1 for a
// malformed date so the caller can degrade gracefully.
long days_from_civil(const std::string& date) {
    if (date.size() != 10 || date[4] != '-' || date[7] != '-') {
        return -1;
    }
    auto digits = [](const std::string& text, std::size_t at) -> long {
        long value = 0;
        for (std::size_t i = 0; i < 2; ++i) {
            char ch = text[at + i];
            if (ch < '0' || ch > '9') {
                return -1;
            }
            value = value * 10 + (ch - '0');
        }
        return value;
    };
    long year = 0;
    for (std::size_t i = 0; i < 4; ++i) {
        char ch = date[i];
        if (ch < '0' || ch > '9') {
            return -1;
        }
        year = year * 10 + (ch - '0');
    }
    const long month = digits(date, 5);
    const long day = digits(date, 8);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return -1;
    }
    const long y = month <= 2 ? year - 1 : year;
    const long era = (y >= 0 ? y : y - 399) / 400;
    const long yoe = y - era * 400;             // [0, 399]
    const long mp = (month + 9) % 12;           // Mar=0 .. Feb=11
    const long doy = (153 * mp + 2) / 5 + day - 1;
    const long doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + doe - 719468;
}

}  // namespace

long days_between(const std::string& earlier, const std::string& later) {
    const long from = days_from_civil(earlier);
    const long to = days_from_civil(later);
    if (from < 0 || to < 0) {
        return 0;
    }
    return to - from;
}

double recency_score(const std::string& updated_at) {
    const long days = days_between(updated_at, kReferenceDate);
    if (days < 0) {
        // Updated after the reference date: full credit.
        return kRecencyWeight;
    }
    double remaining = 1.0 - static_cast<double>(days) / kRecencyWindowDays;
    if (remaining < 0.0) {
        remaining = 0.0;
    }
    return kRecencyWeight * remaining;
}

// ---------------------------------------------------------------------------
// Ranking.
// ---------------------------------------------------------------------------

RankedArticle score_article(const Article& article,
                            const std::vector<std::string>& terms) {
    const std::vector<std::string> title_tokens = tokenize(article.title);
    const std::vector<std::string> body_tokens = tokenize(article.body);
    double text_score = 0.0;
    std::vector<std::string> matched;
    for (const std::string& term : terms) {
        const std::size_t in_title = term_frequency(term, title_tokens);
        const std::size_t in_body = term_frequency(term, body_tokens);
        if (in_title > 0 || in_body > 0) {
            matched.push_back(term);
        }
        text_score += static_cast<double>(in_body) +
                      kTitleBoost * static_cast<double>(in_title);
    }
    const double recency = recency_score(article.updated_at);
    RankedArticle ranked;
    ranked.article = article;
    ranked.score = text_score + recency;
    ranked.text_score = text_score;
    ranked.recency_score = recency;
    ranked.matched_terms = matched;
    return ranked;
}

std::vector<RankedArticle> rank_articles(const std::vector<Article>& articles,
                                         const std::string& query) {
    const std::vector<std::string> terms = tokenize(query);
    std::vector<RankedArticle> ranked;
    ranked.reserve(articles.size());
    for (const Article& article : articles) {
        ranked.push_back(score_article(article, terms));
    }
    std::sort(ranked.begin(), ranked.end(),
              [](const RankedArticle& a, const RankedArticle& b) {
                  if (std::fabs(a.score - b.score) > 1e-9) {
                      return a.score > b.score;
                  }
                  return a.article.id < b.article.id;
              });
    return ranked;
}

// ---------------------------------------------------------------------------
// Loading: a small JSON reader for the articles file.
// ---------------------------------------------------------------------------

namespace {

// A minimal JSON value reader: enough for the articles file (an
// array of objects whose values are strings), with proper string
// escapes and a position for error messages. It is not a general
// JSON parser — numbers, booleans, and null are skipped as opaque
// values, and anything else is an error.
class JsonReader {
   public:
    explicit JsonReader(const std::string& text) : text_(text) {}

    // Parse a JSON string starting at the current position (which
    // must point at the opening quote). Advances past the closing
    // quote. Handles \" \\ \/ \b \f \n \r \t and \uXXXX (only the
    // Basic Multilingual Plane values that fit in one UTF-8
    // sequence are decoded; anything else is kept as-is, which is
    // fine for this file — it contains no escapes at all).
    bool read_string(std::string& out) {
        if (peek() != '"') {
            return fail("expected a string");
        }
        ++pos_;
        out.clear();
        while (pos_ < text_.size()) {
            char ch = text_[pos_++];
            if (ch == '"') {
                return true;
            }
            if (ch == '\\' && pos_ < text_.size()) {
                char esc = text_[pos_++];
                switch (esc) {
                    case '"': out += '"'; break;
                    case '\\': out += '\\'; break;
                    case '/': out += '/'; break;
                    case 'b': out += '\b'; break;
                    case 'f': out += '\f'; break;
                    case 'n': out += '\n'; break;
                    case 'r': out += '\r'; break;
                    case 't': out += '\t'; break;
                    case 'u': {
                        if (pos_ + 4 > text_.size()) {
                            return fail("truncated \\u escape");
                        }
                        unsigned code = 0;
                        for (int i = 0; i < 4; ++i) {
                            char hex = text_[pos_++];
                            code <<= 4;
                            if (hex >= '0' && hex <= '9') {
                                code += static_cast<unsigned>(hex - '0');
                            } else if (hex >= 'a' && hex <= 'f') {
                                code += static_cast<unsigned>(hex - 'a' + 10);
                            } else if (hex >= 'A' && hex <= 'F') {
                                code += static_cast<unsigned>(hex - 'A' + 10);
                            } else {
                                return fail("bad hex digit in \\u escape");
                            }
                        }
                        append_utf8(out, code);
                        break;
                    }
                    default:
                        return fail("unknown string escape");
                }
            } else {
                out += ch;
            }
        }
        return fail("unterminated string");
    }

    // Skip one JSON value of any shape (object, array, string,
    // number, true, false, null).
    bool skip_value() {
        skip_ws();
        char ch = peek();
        if (ch == '"') {
            std::string ignored;
            return read_string(ignored);
        }
        if (ch == '{') {
            return skip_object();
        }
        if (ch == '[') {
            return skip_array();
        }
        // Literal: read until a delimiter.
        std::size_t start = pos_;
        while (pos_ < text_.size()) {
            char c = text_[pos_];
            if (c == ',' || c == '}' || c == ']' || std::isspace(static_cast<unsigned char>(c)) != 0) {
                break;
            }
            ++pos_;
        }
        return pos_ > start;
    }

    bool skip_object() {
        if (!expect('{')) return false;
        skip_ws();
        if (peek() == '}') {
            ++pos_;
            return true;
        }
        while (true) {
            skip_ws();
            std::string key;
            if (!read_string(key)) return false;
            skip_ws();
            if (!expect(':')) return false;
            if (!skip_value()) return false;
            skip_ws();
            if (peek() == ',') {
                ++pos_;
                continue;
            }
            if (peek() == '}') {
                ++pos_;
                return true;
            }
            return fail("expected ',' or '}' in object");
        }
    }

    bool skip_array() {
        if (!expect('[')) return false;
        skip_ws();
        if (peek() == ']') {
            ++pos_;
            return true;
        }
        while (true) {
            if (!skip_value()) return false;
            skip_ws();
            if (peek() == ',') {
                ++pos_;
                continue;
            }
            if (peek() == ']') {
                ++pos_;
                return true;
            }
            return fail("expected ',' or ']' in array");
        }
    }

    void skip_ws() {
        while (pos_ < text_.size() &&
               std::isspace(static_cast<unsigned char>(text_[pos_])) != 0) {
            ++pos_;
        }
    }

    char peek() {
        skip_ws();
        return pos_ < text_.size() ? text_[pos_] : '\0';
    }

    bool expect(char wanted) {
        skip_ws();
        if (pos_ < text_.size() && text_[pos_] == wanted) {
            ++pos_;
            return true;
        }
        return fail(std::string("expected '") + wanted + "'");
    }

    bool fail(const std::string& message) {
        if (error_.empty()) {
            std::ostringstream oss;
            oss << message << " at byte " << pos_;
            error_ = oss.str();
        }
        return false;
    }

    const std::string& error() const { return error_; }
    std::size_t position() const { return pos_; }

    // Parse one article object. The reader must be positioned at
    // the opening '{'. Known string fields are captured; any other
    // field is skipped.
    bool read_article(Article& article) {
        if (!expect('{')) return false;
        skip_ws();
        if (peek() == '}') {
            ++pos_;
            return true;
        }
        while (true) {
            skip_ws();
            std::string key;
            if (!read_string(key)) return false;
            skip_ws();
            if (!expect(':')) return false;
            skip_ws();
            if (key == "id" || key == "title" || key == "body" || key == "updatedAt") {
                std::string value;
                if (!read_string(value)) return false;
                if (key == "id") {
                    article.id = value;
                } else if (key == "title") {
                    article.title = value;
                } else if (key == "body") {
                    article.body = value;
                } else {
                    article.updated_at = value;
                }
            } else {
                if (!skip_value()) return false;
            }
            skip_ws();
            if (peek() == ',') {
                ++pos_;
                continue;
            }
            if (peek() == '}') {
                ++pos_;
                return true;
            }
            return fail("expected ',' or '}' in article");
        }
    }

   private:
    static void append_utf8(std::string& out, unsigned code) {
        if (code < 0x80) {
            out += static_cast<char>(code);
        } else if (code < 0x800) {
            out += static_cast<char>(0xC0 | (code >> 6));
            out += static_cast<char>(0x80 | (code & 0x3F));
        } else {
            out += static_cast<char>(0xE0 | (code >> 12));
            out += static_cast<char>(0x80 | ((code >> 6) & 0x3F));
            out += static_cast<char>(0x80 | (code & 0x3F));
        }
    }

    const std::string text_;
    std::size_t pos_ = 0;
    std::string error_;
};

}  // namespace

bool load_articles(const std::string& path, std::vector<Article>& out,
                   std::string& error) {
    std::ifstream in(path);
    if (!in) {
        error = "cannot open " + path;
        return false;
    }
    std::ostringstream buffer;
    buffer << in.rdbuf();
    if (in.bad()) {
        error = "cannot read " + path;
        return false;
    }
    JsonReader reader(buffer.str());
    if (!reader.expect('[')) {
        error = reader.error();
        return false;
    }
    out.clear();
    if (reader.peek() == ']') {
        return true;  // Empty list is valid, if surprising.
    }
    while (true) {
        Article article;
        if (!reader.read_article(article)) {
            error = reader.error();
            return false;
        }
        if (article.id.empty()) {
            error = "article without an id in " + path;
            return false;
        }
        out.push_back(article);
        reader.skip_ws();
        if (reader.peek() == ',') {
            // Consume the comma via a fresh expect.
            if (!reader.expect(',')) {
                error = reader.error();
                return false;
            }
            continue;
        }
        if (reader.peek() == ']') {
            if (!reader.expect(']')) {
                error = reader.error();
                return false;
            }
            return true;
        }
        error = "expected ',' or ']' in " + path;
        return false;
    }
}

std::string format_ranked(const std::vector<RankedArticle>& ranked,
                          const std::string& query) {
    std::ostringstream out;
    if (query.empty()) {
        out << "Articles (freshest first):\n";
    } else {
        out << "Articles ranked for \"" << query << "\":\n";
    }
    for (const RankedArticle& entry : ranked) {
        out << "  " << entry.article.id << " — " << entry.article.title
            << " (score " << entry.score << ", text " << entry.text_score
            << ", recency " << entry.recency_score << ")\n";
        if (!entry.matched_terms.empty()) {
            out << "      matched: ";
            for (std::size_t i = 0; i < entry.matched_terms.size(); ++i) {
                if (i > 0) out << ", ";
                out << entry.matched_terms[i];
            }
            out << "\n";
        }
        out << "      " << entry.article.body << "\n";
    }
    return out.str();
}

}  // namespace vexia
